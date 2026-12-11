//! One shared oxc traversal for script lint rules.
//!
//! Before this pass every script rule owned an oxc `Visit` implementation, so
//! each rule both walked the whole program again and instantiated its own copy
//! of oxc's walkers. Rules now describe what they read instead: the node kinds
//! whose enter and leave events they handle ([`NodeRule`]). [`ScriptPass`]
//! walks a program (or a subtree) once and dispatches each event, through a
//! per-kind bit table, to the rules that asked for it. It is the only `Visit`
//! implementation those rules need, so oxc's walkers are instantiated once.
//!
//! A rule keeps exactly the events its visitor saw:
//!
//! - an `enter` runs where the visitor's `visit_*` override ran before walking
//!   the node's children, a `leave` where code after that walk ran;
//! - [`Walk::Skip`] is a visitor that did not walk the node: the rule gets no
//!   event inside it and no `leave` for it, while other rules continue;
//! - [`NodeRule::TYPES`] keeps the type syntax a visitor skipped out of its
//!   events (`TSType` subtrees, or all type syntax as the former
//!   `skip_type_syntax!` visitors); syntax no active rule reads is not walked.
//!
//! Every rule writes into its own [`ScriptLintResult`], and callers merge those
//! in rule order, so diagnostics, their order and fixes are unchanged.

use oxc_allocator::UnstableAddress;
use oxc_allocator::{Address, GetAddress};
use oxc_ast::ast::{
    Argument, Expression, FunctionBody, Program, Statement, TSClassImplements, TSIndexSignature,
    TSInterfaceDeclaration, TSType, TSTypeAliasDeclaration, TSTypeAnnotation,
    TSTypeParameterDeclaration, TSTypeParameterInstantiation,
};
use oxc_ast::{AstKind, AstType};

use crate::script_index::{IndexedNode, ProgramIndex};
use oxc_ast_visit::{Visit, walk};

use crate::rules::script::ScriptLintResult;

/// Whether a rule reads the children of the node it just entered.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Walk {
    /// Keep delivering events for the node's children and its `leave`.
    Children,
    /// Deliver nothing for the node's subtree, nor its `leave`.
    Skip,
}

/// Which TypeScript type syntax a rule reads.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum TypeSyntax {
    /// Everything, as a visitor without type overrides.
    All,
    /// No `TSType` subtree, as a visitor whose `visit_ts_type` did nothing.
    SkipTypes,
    /// None: no type annotation, type argument or parameter, type alias,
    /// interface, `implements` clause or index signature (the former
    /// `skip_type_syntax!` visitors).
    RuntimeOnly,
}

/// The node events one script rule reads during a [`ScriptPass`].
pub(crate) trait NodeRule<'a> {
    /// Kinds whose `enter` events this rule handles.
    const ENTER: &'static [AstType];
    /// Kinds whose `leave` events this rule handles.
    const LEAVE: &'static [AstType] = &[];
    /// The TypeScript type syntax the rule reads.
    const TYPES: TypeSyntax;
    /// The rule reads the chain of nodes enclosing the one it enters.
    const ANCESTORS: bool = false;
    /// The kind lists as compile-time bit sets.
    #[doc(hidden)]
    const INTEREST: Interest = Interest {
        enter: KindSet::of(Self::ENTER),
        leave: KindSet::of(Self::LEAVE),
        types: Self::TYPES,
        ancestors: Self::ANCESTORS,
    };

    fn enter(&mut self, kind: AstKind<'a>, result: &mut ScriptLintResult) -> Walk {
        let _ = (kind, result);
        Walk::Children
    }

    fn leave(&mut self, kind: AstKind<'a>, result: &mut ScriptLintResult) {
        let _ = (kind, result);
    }

    /// [`NodeRule::enter`] with the enclosing nodes, outermost first, for
    /// rules declaring [`NodeRule::ANCESTORS`].
    fn enter_in(
        &mut self,
        kind: AstKind<'a>,
        ancestors: &[AstKind<'a>],
        result: &mut ScriptLintResult,
    ) -> Walk {
        let _ = ancestors;
        self.enter(kind, result)
    }

    /// Runs after the traversal, where a visitor's caller reported what the
    /// walk collected.
    fn finish(&mut self, result: &mut ScriptLintResult) {
        let _ = result;
    }
}

/// Node kinds as a bit set, built at compile time from a rule's kind lists.
#[derive(Clone, Copy)]
pub(crate) struct KindSet([u64; KIND_WORDS]);

const KIND_WORDS: usize = KINDS.div_ceil(u64::BITS as usize);

impl KindSet {
    #[expect(
        clippy::indexing_slicing,
        reason = "const evaluation: every AstType is below KINDS, so its word index is below KIND_WORDS"
    )]
    const fn of(kinds: &[AstType]) -> Self {
        let mut words = [0u64; KIND_WORDS];
        let mut index = 0;
        while index < kinds.len() {
            let kind = kinds[index] as usize;
            words[kind / 64] |= 1 << (kind % 64);
            index += 1;
        }
        Self(words)
    }

    #[inline]
    fn contains(self, kind: AstType) -> bool {
        self.has(kind as usize)
    }

    #[inline]
    fn union(self, other: Self) -> Self {
        let mut words = self.0;
        for (word, other) in words.iter_mut().zip(other.0) {
            *word |= other;
        }
        Self(words)
    }

    /// The kinds in the set, ascending.
    fn kinds(self) -> impl Iterator<Item = usize> {
        self.0
            .into_iter()
            .enumerate()
            .flat_map(|(word_index, word)| {
                let mut bits = word;
                std::iter::from_fn(move || {
                    (bits != 0).then(|| {
                        let bit = bits.trailing_zeros() as usize;
                        bits &= bits - 1;
                        word_index * 64 + bit
                    })
                })
            })
    }

    #[inline]
    fn is_empty(self) -> bool {
        self.0.iter().all(|&word| word == 0)
    }

    #[inline]
    fn has(self, kind: usize) -> bool {
        self.0
            .get(kind / 64)
            .is_some_and(|word| word >> (kind % 64) & 1 == 1)
    }
}

/// What one rule listens to, fixed per rule type.
#[derive(Clone, Copy)]
pub(crate) struct Interest {
    enter: KindSet,
    leave: KindSet,
    types: TypeSyntax,
    ancestors: bool,
}

/// Borrow a rule's own state back out of its [`PassRule`].
pub(crate) trait StateMut<S> {
    fn state_mut(&mut self) -> Option<&mut S>;
}

/// Declares the closed set of pass rules: one enum variant per rule state,
/// dispatched by `match`, so no rule needs its own `Visit` instantiation.
macro_rules! pass_rules {
    ($($variant:ident($state:ty)),+ $(,)?) => {
        /// The state of one script rule taking part in a [`ScriptPass`]. Only
        /// built-in rules construct one; other rules keep their own checks.
        pub struct PassRule<'a>(PassRuleState<'a>);

        enum PassRuleState<'a> {
            $($variant($state),)+
            /// Ties the lifetime rule states may borrow; never constructed.
            #[expect(dead_code, reason = "uninhabited lifetime carrier")]
            Lifetime(std::convert::Infallible, std::marker::PhantomData<&'a ()>),
        }

        $(
            impl<'a> From<$state> for PassRule<'a> {
                #[inline]
                fn from(state: $state) -> Self {
                    Self(PassRuleState::$variant(state))
                }
            }

            impl<'a> StateMut<$state> for PassRule<'a> {
                #[inline]
                fn state_mut(&mut self) -> Option<&mut $state> {
                    match &mut self.0 {
                        PassRuleState::$variant(state) => Some(state),
                        _ => None,
                    }
                }
            }

            impl<'a> TryFrom<PassRule<'a>> for $state {
                type Error = PassRule<'a>;

                #[inline]
                fn try_from(rule: PassRule<'a>) -> Result<Self, Self::Error> {
                    match rule.0 {
                        PassRuleState::$variant(state) => Ok(state),
                        other => Err(PassRule(other)),
                    }
                }
            }
        )+

        impl<'a> PassRule<'a> {
            /// Whether the rule reads leave events, which a replay can only
            /// give by visiting every node in order.
            pub(crate) fn reads_tree_order(&self) -> bool {
                !self.interest().leave.is_empty()
            }

            fn interest(&self) -> Interest {
                match &self.0 {
                    $(PassRuleState::$variant(_) => <$state as NodeRule<'static>>::INTEREST,)+
                    PassRuleState::Lifetime(never, _) => match *never {},
                }
            }

            #[inline]
            fn enter<'n>(
                &mut self,
                kind: AstKind<'n>,
                ancestors: &[AstKind<'n>],
                result: &mut ScriptLintResult,
            ) -> Walk {
                match &mut self.0 {
                    $(PassRuleState::$variant(state) => NodeRule::enter_in(state, kind, ancestors, result),)+
                    PassRuleState::Lifetime(never, _) => match *never {},
                }
            }

            #[inline]
            fn leave<'n>(&mut self, kind: AstKind<'n>, result: &mut ScriptLintResult) {
                match &mut self.0 {
                    $(PassRuleState::$variant(state) => NodeRule::leave(state, kind, result),)+
                    PassRuleState::Lifetime(never, _) => match *never {},
                }
            }

            fn finish(&mut self, result: &mut ScriptLintResult) {
                match &mut self.0 {
                    $(PassRuleState::$variant(state) => NodeRule::<'static>::finish(state, result),)+
                    PassRuleState::Lifetime(never, _) => match *never {},
                }
            }
        }
    };
}

pass_rules! {
    RequireFunctionReturnType(crate::rules::script::require_function_return_type::ReturnTypeVisitor<'a>),
    ComponentObjects(crate::rules::vue::configured::component_scan::ComponentObjects<'a>),
    ComponentDefinitionsScanner(crate::rules::vue::component_definitions::Scanner<'a>),
    VueDependencySpecifiers(crate::linter::corsa_session::vue_dependencies::specifiers::Specifiers),
    StrictBooleanConditions(crate::linter::native_type_aware::strict_boolean::queries::Collector),
    HandlerFreeNames(crate::rules::opinionated::vue::v_on_handler_style::upstream::FreeNames<'a,'a>),
    TemplateRefFactoryBindings(crate::rules::script::prefer_use_template_ref::factory_bindings::FactoryBindings<'a>),
    ExposeRenderProbe(crate::rules::script::require_expose::setup::RenderProbe<'a,'a>),
    DupeKeysReferences(crate::rules::script::no_dupe_keys::setup::derivation::References<'a>),
    PropsDefaultThis(crate::rules::script::no_deprecated_props_default_this::ThisVisitor<'a>),
    RestrictedGlobals(crate::rules::script::no_restricted_globals::RestrictedVisitor<'a>),
    MacroLocalReferences(crate::rules::script::macro_validity::LocalReferences<'a,'a>),
    UnusedPropertiesReferences(crate::rules::vue::no_unused_properties::usage::ScriptReferenceVisitor<'a>),
    FilterUnionSpans(crate::rules::vue::no_deprecated_filter::assertion_types::UnionSpans<'a>),
    DupeElseIfLiterals(crate::rules::vue::no_dupe_v_else_if::LiteralSpans),
    TemplateShadowBindings(crate::rules::opinionated::vue::no_template_shadow::script_bindings::VueObjectBindingCollector<'a,'a>),
    GlobalComponentRegistration(crate::rules::vue::no_reserved_component_names::extract::GlobalComponentRegistrationVisitor),
    ScriptMutations(crate::rules::vue::no_mutating_props::script_mutations::MutationCollector<'a>),
    CompatibilityOptionsEmits(crate::rules::vue::compatibility_sfc::events::OptionsEmits<'a>),
    UnsupportedFeatures(crate::rules::vue::configured::unsupported_features::FeatureVisitor<'a>),
    PropsScanCollector(crate::rules::vue::configured::props_scan::Collector<'a>),
    RestrictedCustomEventEmit(crate::rules::vue::configured::restricted_custom_event::EmitVisitor<'a>),
    AwaitCallScan(crate::rules::vue::configured::await_call::Scan<'a>),
    AwaitCallComponents(crate::rules::vue::configured::await_call::Components<'a>),
    SetupRefCollector(crate::rules::script::prefer_use_template_ref::SetupRefCollector<'a, 'a, 'a>),
    ValueWrites(crate::rules::script::prefer_use_template_ref::declarations::ValueWrites),
    WrittenBindings(crate::rules::script::prefer_use_template_ref::declarations::WrittenBindings<'a>),
    VueObjectCollector(crate::rules::script::vue_object::Collector<'a, 'a>),
    ObjectSpans(crate::rules::script::vue_object::ObjectSpans),
    SideEffect(crate::rules::script::no_side_effects_in_computed::SideEffectVisitor<'a>),
    DefineModel(crate::rules::script::props_emits::require_prop_types::DefineModelVisitor<'a>),
    SetupDefaults(crate::rules::script::props_emits::require_valid_default_prop::macros::SetupDefaults<'a, 'a, 'a>),
    Slots(crate::rules::script::require_explicit_slots::declared::SlotsVisitor<'a>),
    DefineComponent(crate::rules::script::no_boolean_default::DefineComponentVisitor<'a, 'a>),
    TopLevelRef(crate::rules::script::no_top_level_ref_in_script::TopLevelRefVisitor<'a>),
    AfterAwaitScan(crate::rules::script::after_await::Scan<'a>),
    AfterAwaitComponents(crate::rules::script::after_await::Components<'a>),
    NestedComponent(crate::rules::script::no_unstable_nested_components::NestedComponentVisitor),
    OptionsMethod(crate::rules::script::no_unstable_nested_components::OptionsMethodVisitor),
    NoDeprecatedEventsApi(crate::rules::script::no_deprecated_events_api::NoDeprecatedEventsApiVisitor<'a>),
    JsxUse(crate::rules::script::jsx_uses_vars::JsxUseVisitor),
    PreferUseSlots(crate::rules::script::prefer_use_slots::PreferUseSlotsVisitor),
    PreferUseAttrs(crate::rules::script::prefer_use_attrs::PreferUseAttrsVisitor),
    PreferComputed(crate::rules::script::prefer_computed::PreferComputedVisitor),
    DeleteSet(crate::rules::script::no_deprecated_delete_set::DeleteSetVisitor),
    PreferRef(crate::rules::script::prefer_ref_over_reactive::PreferRefVisitor),
    NoDeprecatedDollarScopedSlotsApi(crate::rules::script::no_deprecated_dollar_scopedslots_api::NoDeprecatedDollarScopedSlotsApiVisitor<'a>),
    RestrictedMembers(crate::rules::script::no_restricted_members::RestrictedMembersVisitor<'a>),
    NoDeprecatedDollarListenersApi(crate::rules::script::no_deprecated_dollar_listeners_api::NoDeprecatedDollarListenersApiVisitor),
    DefinePropsDeclaration(crate::rules::script::define_props_declaration::DefinePropsDeclarationVisitor),
    Keycodes(crate::rules::script::no_deprecated_vue_config_keycodes::KeycodesVisitor),
    PreferImportMeta(crate::rules::script::prefer_import_meta::PreferImportMetaVisitor),
    RouterPush(crate::rules::script::vue_router_prefer_named_push::RouterPushVisitor),
    RequireSymbolProvide(crate::rules::script::require_symbol_provide::RequireSymbolProvideVisitor),
    NoNextTick(crate::rules::script::no_next_tick::NoNextTickPass),
}

/// At most this many rules share one traversal (one bit each).
const MAX_RULES: usize = u64::BITS as usize;
const KINDS: usize = oxc_ast::ast_kind::AST_TYPE_MAX as usize + 1;

/// Rules sharing one traversal. Results come back in the order rules were added.
pub(crate) struct ScriptPass<'a> {
    rules: Vec<PassRule<'a>>,
}

impl<'a> ScriptPass<'a> {
    pub(crate) fn new() -> Self {
        Self { rules: Vec::new() }
    }

    /// Add a rule; its result is at the returned index after a run.
    pub(crate) fn add(&mut self, rule: impl Into<PassRule<'a>>) -> usize {
        self.rules.push(rule.into());
        self.rules.len() - 1
    }

    /// Run one rule over `program` on its own, appending to `result`.
    pub(crate) fn check(
        rule: impl Into<PassRule<'a>>,
        program: &Program<'_>,
        result: &mut ScriptLintResult,
    ) {
        let mut rules = [rule.into()];
        run_slice(
            &mut rules,
            std::slice::from_mut(result),
            Root::Program(program),
            None,
        );
    }

    /// Run one rule state over `root` and hand it back with its diagnostics,
    /// for rules that walk a subtree and then read what they collected. A
    /// pass returns every rule as the variant it was added as, so this is
    /// always `Some`.
    pub(crate) fn walk<S>(state: S, root: Root<'_, '_>) -> Option<(S, ScriptLintResult)>
    where
        S: Into<PassRule<'a>> + TryFrom<PassRule<'a>>,
    {
        Self::walk_in(None, state, root)
    }

    /// [`ScriptPass::walk`], replaying `index` when it holds `root`.
    pub(crate) fn walk_in<'n, S>(
        index: Option<&ProgramIndex<'n>>,
        state: S,
        root: Root<'_, 'n>,
    ) -> Option<(S, ScriptLintResult)>
    where
        S: Into<PassRule<'a>> + TryFrom<PassRule<'a>>,
    {
        let mut rules = [state.into()];
        let mut results = [ScriptLintResult::default()];
        run_slice(&mut rules, &mut results, root, index);
        let [rule] = rules;
        let [result] = results;
        Some((S::try_from(rule).ok()?, result))
    }

    /// Run one rule state over `root` for its effects, such as a state that
    /// writes into a borrowed result.
    pub(crate) fn visit(state: impl Into<PassRule<'a>>, root: Root<'_, '_>) {
        Self::visit_in(None, state, root);
    }

    /// [`ScriptPass::visit`], replaying `index` when it holds `root`.
    pub(crate) fn visit_in<'n>(
        index: Option<&ProgramIndex<'n>>,
        state: impl Into<PassRule<'a>>,
        root: Root<'_, 'n>,
    ) {
        let mut rules = [state.into()];
        let mut results = [ScriptLintResult::default()];
        run_slice(&mut rules, &mut results, root, index);
    }

    /// Walk `statements` in order for one rule state, calling `before` with
    /// that state ahead of each statement, for rules that read their own
    /// progress between statements. With the `index` of the program whose
    /// body `statements` are, each statement replays its subtree.
    pub(crate) fn walk_statements<'n, S>(
        index: Option<&ProgramIndex<'n>>,
        state: S,
        statements: &[Statement<'n>],
        mut before: impl FnMut(&mut S, &Statement<'n>),
    ) -> Option<(S, ScriptLintResult)>
    where
        S: Into<PassRule<'a>> + TryFrom<PassRule<'a>>,
        PassRule<'a>: StateMut<S>,
    {
        let mut rules = [state.into()];
        let mut results = [ScriptLintResult::default()];
        {
            let mut walker = Walker::new(&mut rules, &mut results);
            // The program's children in order: its statements, after any
            // hashbang and directives.
            let mut children = index.map(|index| (index, 1u32));
            for statement in statements {
                if let Some(state) = walker.rules.first_mut().and_then(StateMut::state_mut) {
                    before(state, statement);
                }
                let range = children
                    .as_mut()
                    .and_then(|(index, next)| index.next_child_at(next, statement.address()));
                match (children, range) {
                    (Some((index, _)), Some((start, end))) => {
                        walker.replay(index.nodes(), start, end, index);
                    }
                    _ => {
                        children = None;
                        walker.visit_statement(statement);
                    }
                }
            }
            walker.finish();
        }
        let [rule] = rules;
        let [result] = results;
        Some((S::try_from(rule).ok()?, result))
    }

    /// Walk `root` once for every added rule, replaying `index` instead when
    /// it holds `root`.
    pub(crate) fn run_in<'n>(
        mut self,
        index: Option<&ProgramIndex<'n>>,
        root: Root<'_, 'n>,
    ) -> Vec<ScriptLintResult> {
        let mut results = Vec::with_capacity(self.rules.len());
        results.resize_with(self.rules.len(), ScriptLintResult::default);
        run_slice(&mut self.rules, &mut results, root, index);
        results
    }
}

/// Walk `root` for `rules`, each writing into the result at its index. With an
/// index holding `root`, replay it instead of walking the tree.
fn run_slice<'n>(
    rules: &mut [PassRule<'_>],
    results: &mut [ScriptLintResult],
    root: Root<'_, 'n>,
    index: Option<&ProgramIndex<'n>>,
) {
    let indexed = index.and_then(|index| Some((index, root.range_in(index)?)));
    // Rules beyond one bit table take further traversals of the same tree.
    for (rules, results) in rules
        .chunks_mut(MAX_RULES)
        .zip(results.chunks_mut(MAX_RULES))
    {
        let mut walker = Walker::new(rules, results);
        match indexed {
            Some((index, (start, end))) => walker.replay(index.nodes(), start, end, index),
            None => root.walk(&mut walker),
        }
        walker.finish();
    }
}

/// Where a [`ScriptPass`] starts walking.
#[derive(Clone, Copy)]
pub(crate) enum Root<'r, 'a> {
    Program(&'r Program<'a>),
    Expression(&'r Expression<'a>),
    Statements(&'r [Statement<'a>]),
    FunctionBody(&'r FunctionBody<'a>),
    Argument(&'r Argument<'a>),
}

impl<'n> Root<'_, 'n> {
    /// The index positions `[start, end)` that replay this root, when `index`
    /// holds it as one contiguous run.
    fn range_in(self, index: &ProgramIndex<'_>) -> Option<(u32, u32)> {
        let end_of = |position: u32| {
            index
                .nodes()
                .get(position as usize)
                .map(|node| (position, node.end))
        };
        match self {
            Root::Program(program) => index
                .indexes(program)
                .then(|| (0, index.nodes().len() as u32)),
            Root::Expression(expression) => end_of(index.position_of(expression.address())?),
            Root::Argument(argument) => end_of(index.position_of(argument.address())?),
            Root::FunctionBody(body) => end_of(index.position_of(body.unstable_address())?),
            Root::Statements(statements) => {
                let (Some(first), Some(last)) = (statements.first(), statements.last()) else {
                    return Some((0, 0));
                };
                let (start, _) = end_of(index.position_of(first.address())?)?;
                let (_, end) = end_of(index.position_of(last.address())?)?;
                (start <= end).then_some((start, end))
            }
        }
    }

    fn walk(self, walker: &mut Walker<'_, '_, 'n>) {
        match self {
            Root::Program(program) => walker.visit_program(program),
            Root::Expression(expression) => walker.visit_expression(expression),
            Root::Statements(statements) => {
                for statement in statements {
                    walker.visit_statement(statement);
                }
            }
            Root::FunctionBody(body) => walker.visit_function_body(body),
            Root::Argument(argument) => walker.visit_argument(argument),
        }
    }
}

/// The node a rule skipped the subtree of, until that node's `leave`.
#[derive(Clone, Copy)]
struct Mark {
    ty: AstType,
    address: Address,
}

/// Per-kind dispatch. One rule reads its compile-time kind sets directly; a
/// shared pass builds a table of rule bits per kind once per traversal.
enum Dispatch {
    Single {
        interest: Interest,
        mark: Option<Mark>,
    },
    Table(Box<Table>),
}

struct Table {
    enter: [u64; KINDS],
    leave: [u64; KINDS],
    marks: [Option<Mark>; MAX_RULES],
}

struct Walker<'p, 'a, 'n> {
    rules: &'p mut [PassRule<'a>],
    results: &'p mut [ScriptLintResult],
    dispatch: Dispatch,
    /// Rules reading no `TSType` subtree, and rules reading no type syntax.
    skip_types: u64,
    runtime_only: u64,
    /// Rules inside a subtree they skipped.
    skipping: u64,
    /// Rules taking no events here: skipping, or inside type syntax they skip.
    blocked: u64,
    /// Kinds any rule enters or leaves: other nodes cost one bit test.
    enter_any: KindSet,
    leave_any: KindSet,
    /// Depth inside `TSType` subtrees, and inside any type syntax.
    ts_type_depth: u32,
    type_syntax_depth: u32,
    /// Enclosing nodes, kept only while a rule reads them.
    ancestors: Option<Vec<AstKind<'n>>>,
    /// Rules reading ancestors, one bit each.
    ancestor_rules: u64,
}

impl<'p, 'a, 'n> Walker<'p, 'a, 'n> {
    fn new(rules: &'p mut [PassRule<'a>], results: &'p mut [ScriptLintResult]) -> Self {
        let mut skip_types = 0;
        let mut runtime_only = 0;
        let mut table: Option<Box<Table>> = (rules.len() > 1).then(|| {
            Box::new(Table {
                enter: [0; KINDS],
                leave: [0; KINDS],
                marks: [None; MAX_RULES],
            })
        });
        let mut single = None;
        let mut ancestor_rules = 0u64;
        let mut enter_any = KindSet::of(&[]);
        let mut leave_any = KindSet::of(&[]);
        for (index, rule) in rules.iter().enumerate() {
            let bit = 1u64 << index;
            let interest = rule.interest();
            enter_any = enter_any.union(interest.enter);
            if interest.ancestors {
                ancestor_rules |= bit;
            }
            leave_any = leave_any.union(interest.leave);
            match interest.types {
                TypeSyntax::All => {}
                TypeSyntax::SkipTypes => skip_types |= bit,
                TypeSyntax::RuntimeOnly => {
                    skip_types |= bit;
                    runtime_only |= bit;
                }
            }
            match &mut table {
                Some(table) => {
                    for kind in interest.enter.kinds() {
                        if let Some(slot) = table.enter.get_mut(kind) {
                            *slot |= bit;
                        }
                    }
                    for kind in interest.leave.kinds() {
                        if let Some(slot) = table.leave.get_mut(kind) {
                            *slot |= bit;
                        }
                    }
                }
                None => single = Some(interest),
            }
        }
        let dispatch = match (table, single) {
            (Some(table), _) => Dispatch::Table(table),
            (None, Some(interest)) => Dispatch::Single {
                interest,
                mark: None,
            },
            (None, None) => Dispatch::Single {
                interest: Interest {
                    enter: KindSet::of(&[]),
                    leave: KindSet::of(&[]),
                    types: TypeSyntax::RuntimeOnly,
                    ancestors: false,
                },
                mark: None,
            },
        };
        Self {
            rules,
            results,
            dispatch,
            skip_types,
            runtime_only,
            skipping: 0,
            blocked: 0,
            enter_any,
            leave_any,
            ts_type_depth: 0,
            type_syntax_depth: 0,
            ancestors: (ancestor_rules != 0).then(Vec::new),
            ancestor_rules,
        }
    }

    /// Rule bits listening to `ty`, before skip and type-syntax masking.
    #[inline]
    fn table(&self, ty: AstType, enter: bool) -> u64 {
        match &self.dispatch {
            Dispatch::Single { interest, .. } => {
                let set = if enter {
                    interest.enter
                } else {
                    interest.leave
                };
                u64::from(set.contains(ty))
            }
            Dispatch::Table(table) => {
                let row = if enter { &table.enter } else { &table.leave };
                row.get(ty as usize).copied().unwrap_or(0)
            }
        }
    }

    #[inline]
    fn listening(&self, table: u64) -> u64 {
        table & !self.blocked
    }

    /// Recompute `blocked` after a skip or a type-syntax depth changes.
    #[inline]
    fn reblock(&mut self) {
        let mut blocked = self.skipping;
        if self.ts_type_depth > 0 {
            blocked |= self.skip_types;
        }
        if self.type_syntax_depth > 0 {
            blocked |= self.runtime_only;
        }
        self.blocked = blocked;
    }

    fn mark(&mut self, index: usize, mark: Mark) {
        self.skipping |= 1 << index;
        self.reblock();
        match &mut self.dispatch {
            Dispatch::Single { mark: slot, .. } => *slot = Some(mark),
            Dispatch::Table(table) => {
                if let Some(slot) = table.marks.get_mut(index) {
                    *slot = Some(mark);
                }
            }
        }
    }

    /// Rules that skipped the subtree of the node now being left resume.
    fn unmark(&mut self, ty: AstType, address: Address) {
        let matches =
            |mark: &Option<Mark>| mark.is_some_and(|mark| mark.ty == ty && mark.address == address);
        match &mut self.dispatch {
            Dispatch::Single { mark, .. } => {
                if matches(mark) {
                    *mark = None;
                    self.skipping = 0;
                    self.reblock();
                }
            }
            Dispatch::Table(table) => {
                let mut skipping = self.skipping;
                while skipping != 0 {
                    let index = skipping.trailing_zeros() as usize;
                    skipping &= skipping - 1;
                    if let Some(mark) = table.marks.get_mut(index)
                        && matches(mark)
                    {
                        *mark = None;
                        self.skipping &= !(1 << index);
                    }
                }
                self.reblock();
            }
        }
    }

    fn dispatch_enter(&mut self, kind: AstKind<'n>, ty: AstType) {
        let mut rules = self.listening(self.table(ty, true));
        let empty: &[AstKind<'n>] = &[];
        while rules != 0 {
            let index = rules.trailing_zeros() as usize;
            rules &= rules - 1;
            let ancestors = self.ancestors.as_deref().unwrap_or(empty);
            if let (Some(rule), Some(result)) =
                (self.rules.get_mut(index), self.results.get_mut(index))
                && rule.enter(kind, ancestors, result) == Walk::Skip
            {
                self.mark(
                    index,
                    Mark {
                        ty,
                        address: kind.address(),
                    },
                );
            }
        }
    }

    #[inline]
    fn dispatch_leave(&mut self, kind: AstKind<'n>) {
        let ty = kind.ty();
        if self.skipping == 0 && !self.leave_any.contains(ty) {
            return;
        }
        let mut rules = self.listening(self.table(ty, false));
        while rules != 0 {
            let index = rules.trailing_zeros() as usize;
            rules &= rules - 1;
            if let (Some(rule), Some(result)) =
                (self.rules.get_mut(index), self.results.get_mut(index))
            {
                rule.leave(kind, result);
            }
        }
        if self.skipping != 0 {
            self.unmark(ty, kind.address());
        }
    }

    /// Replay `nodes[start..end]`, the subtree of a root, as a walk of that
    /// root dispatches it. Type-syntax depths count from the root.
    fn replay(
        &mut self,
        nodes: &[IndexedNode<'n>],
        start: u32,
        end: u32,
        index: &ProgramIndex<'n>,
    ) {
        let Some(root) = nodes.get(start as usize) else {
            return;
        };
        let base = (root.ts_type_depth, root.type_syntax_depth);
        if self.leave_any.is_empty() {
            self.replay_kinds(nodes, start, end, base, index);
        } else {
            self.replay_all(nodes, start, end, base);
        }
        // A replay ends back at its root's depth, as a walk does.
        if self.ts_type_depth != 0 || self.type_syntax_depth != 0 {
            self.ts_type_depth = 0;
            self.type_syntax_depth = 0;
            self.reblock();
        }
    }

    /// Set type-syntax depths for a node, relative to the replayed root.
    #[inline]
    fn place(&mut self, node: &IndexedNode<'n>, base: (u16, u16)) {
        let ts = node.ts_type_depth.saturating_sub(base.0);
        let syntax = node.type_syntax_depth.saturating_sub(base.1);
        if (ts > 0) != (self.ts_type_depth > 0) || (syntax > 0) != (self.type_syntax_depth > 0) {
            self.ts_type_depth = u32::from(ts);
            self.type_syntax_depth = u32::from(syntax);
            self.reblock();
        }
    }

    /// Every enter and leave event in order, for rules reading leaves or
    /// ancestors.
    fn replay_all(&mut self, nodes: &[IndexedNode<'n>], start: u32, end: u32, base: (u16, u16)) {
        let mut open: Vec<u32> = Vec::new();
        for position in start..end {
            while let Some(&top) = open.last()
                && nodes
                    .get(top as usize)
                    .is_some_and(|node| node.end <= position)
            {
                open.pop();
                if let Some(node) = nodes.get(top as usize) {
                    self.place(node, base);
                    self.leave_node(node.kind);
                }
            }
            if let Some(node) = nodes.get(position as usize) {
                self.place(node, base);
                self.enter_node(node.kind);
                open.push(position);
            }
        }
        while let Some(top) = open.pop() {
            if let Some(node) = nodes.get(top as usize) {
                self.place(node, base);
                self.leave_node(node.kind);
            }
        }
    }

    /// Enter events of the kinds the rules read, for rules not reading leaves:
    /// merged in pre-order from the index's per-kind lists, or a scan of the
    /// range when the rules read many kinds. Ancestors come from parent links.
    fn replay_kinds(
        &mut self,
        nodes: &[IndexedNode<'n>],
        start: u32,
        end: u32,
        base: (u16, u16),
        index: &ProgramIndex<'n>,
    ) {
        const MERGED: usize = 8;
        let mut lists: [&[u32]; MERGED] = [&[]; MERGED];
        let mut count = 0;
        for kind in (0..crate::script_index::KINDS).filter(|&kind| self.enter_any.has(kind)) {
            let list = index.kind_positions(kind, start, end);
            if list.is_empty() {
                continue;
            }
            let Some(slot) = lists.get_mut(count) else {
                count = MERGED + 1;
                break;
            };
            *slot = list;
            count += 1;
        }
        let mut skip_until = [0u32; MAX_RULES];
        let lists = lists.get_mut(..count.min(MERGED)).unwrap_or_default();
        if count == 1
            && let [list] = lists
        {
            for &position in list.iter() {
                self.replay_enter(nodes, position, start, base, &mut skip_until);
            }
            return;
        }
        let events: usize = lists.iter().map(|list| list.len()).sum();
        // A merge looks at every list per event; past about half a byte scan
        // per node, scanning the range's kinds is cheaper.
        if count > MERGED || events * count * 2 > (end - start) as usize {
            let kinds = index
                .kinds()
                .get(start as usize..end as usize)
                .unwrap_or_default();
            for (position, &kind) in (start..end).zip(kinds) {
                if self.enter_any.has(usize::from(kind)) {
                    self.replay_enter(nodes, position, start, base, &mut skip_until);
                }
            }
            return;
        }
        loop {
            let mut next: Option<(usize, u32)> = None;
            for (which, list) in lists.iter().enumerate() {
                if let Some(&position) = list.first()
                    && next.is_none_or(|(_, best)| position < best)
                {
                    next = Some((which, position));
                }
            }
            let Some((which, position)) = next else {
                break;
            };
            if let Some(list) = lists.get_mut(which) {
                *list = list.get(1..).unwrap_or_default();
            }
            self.replay_enter(nodes, position, start, base, &mut skip_until);
        }
    }

    /// Dispatch the enter event of `nodes[position]` to rules not skipping
    /// past it, with its ancestors below the replay root `start` when a rule
    /// reads them.
    #[inline]
    fn replay_enter(
        &mut self,
        nodes: &[IndexedNode<'n>],
        position: u32,
        start: u32,
        base: (u16, u16),
        skip_until: &mut [u32; MAX_RULES],
    ) {
        let Some(node) = nodes.get(position as usize) else {
            return;
        };
        let ty = node.kind.ty();
        if !self.enter_any.contains(ty) {
            return;
        }
        self.place(node, base);
        let mut rules = self.listening(self.table(ty, true));
        if rules == 0 {
            return;
        }
        if rules & self.ancestor_rules != 0
            && let Some(ancestors) = &mut self.ancestors
        {
            ancestors.clear();
            let mut parent = node.parent;
            while parent != u32::MAX
                && parent >= start
                && let Some(enclosing) = nodes.get(parent as usize)
            {
                ancestors.push(enclosing.kind);
                parent = enclosing.parent;
            }
            ancestors.reverse();
        }
        let empty: &[AstKind<'n>] = &[];
        while rules != 0 {
            let rule_index = rules.trailing_zeros() as usize;
            rules &= rules - 1;
            if skip_until
                .get(rule_index)
                .is_some_and(|&until| position < until)
            {
                continue;
            }
            let ancestors = if self.ancestor_rules >> rule_index & 1 == 1 {
                self.ancestors.as_deref().unwrap_or(empty)
            } else {
                empty
            };
            if let (Some(rule), Some(result)) = (
                self.rules.get_mut(rule_index),
                self.results.get_mut(rule_index),
            ) && rule.enter(node.kind, ancestors, result) == Walk::Skip
                && let Some(until) = skip_until.get_mut(rule_index)
            {
                *until = node.end;
            }
        }
    }

    fn finish(&mut self) {
        for (rule, result) in self.rules.iter_mut().zip(self.results.iter_mut()) {
            rule.finish(result);
        }
    }

    /// Rules still taking events, outside any skipped subtree.
    #[inline]
    fn active(&self) -> u64 {
        let all = if self.rules.len() == MAX_RULES {
            u64::MAX
        } else {
            (1u64 << self.rules.len()) - 1
        };
        all & !self.skipping
    }

    /// Walk a `TSType` subtree only when an active rule reads it.
    #[inline]
    fn in_ts_type(&mut self, walk: impl FnOnce(&mut Self)) {
        if self.active() & !self.skip_types == 0 {
            return;
        }
        self.ts_type_depth += 1;
        self.type_syntax_depth += 1;
        self.reblock();
        walk(self);
        self.type_syntax_depth -= 1;
        self.ts_type_depth -= 1;
        self.reblock();
    }

    /// Walk other type syntax only when an active rule reads type syntax.
    #[inline]
    fn in_type_syntax(&mut self, walk: impl FnOnce(&mut Self)) {
        if self.active() & !self.runtime_only == 0 {
            return;
        }
        self.type_syntax_depth += 1;
        self.reblock();
        walk(self);
        self.type_syntax_depth -= 1;
        self.reblock();
    }
}

impl<'n> Visit<'n> for Walker<'_, '_, 'n> {
    #[inline]
    fn enter_node(&mut self, kind: AstKind<'n>) {
        let ty = kind.ty();
        if self.enter_any.contains(ty) {
            self.dispatch_enter(kind, ty);
        }
        if let Some(ancestors) = &mut self.ancestors {
            ancestors.push(kind);
        }
    }

    #[inline]
    fn leave_node(&mut self, kind: AstKind<'n>) {
        if let Some(ancestors) = &mut self.ancestors {
            ancestors.pop();
        }
        self.dispatch_leave(kind);
    }

    fn visit_ts_type(&mut self, it: &TSType<'n>) {
        self.in_ts_type(|walker| walk::walk_ts_type(walker, it));
    }

    fn visit_ts_type_annotation(&mut self, it: &TSTypeAnnotation<'n>) {
        self.in_type_syntax(|walker| walk::walk_ts_type_annotation(walker, it));
    }

    fn visit_ts_type_parameter_declaration(&mut self, it: &TSTypeParameterDeclaration<'n>) {
        self.in_type_syntax(|walker| walk::walk_ts_type_parameter_declaration(walker, it));
    }

    fn visit_ts_type_parameter_instantiation(&mut self, it: &TSTypeParameterInstantiation<'n>) {
        self.in_type_syntax(|walker| walk::walk_ts_type_parameter_instantiation(walker, it));
    }

    fn visit_ts_type_alias_declaration(&mut self, it: &TSTypeAliasDeclaration<'n>) {
        self.in_type_syntax(|walker| walk::walk_ts_type_alias_declaration(walker, it));
    }

    fn visit_ts_interface_declaration(&mut self, it: &TSInterfaceDeclaration<'n>) {
        self.in_type_syntax(|walker| walk::walk_ts_interface_declaration(walker, it));
    }

    fn visit_ts_class_implements(&mut self, it: &TSClassImplements<'n>) {
        self.in_type_syntax(|walker| walk::walk_ts_class_implements(walker, it));
    }

    fn visit_ts_index_signature(&mut self, it: &TSIndexSignature<'n>) {
        self.in_type_syntax(|walker| walk::walk_ts_index_signature(walker, it));
    }
}
