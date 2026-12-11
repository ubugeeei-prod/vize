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
//! - [`NodeRule::RUNTIME_ONLY`] rules get no event inside TypeScript type
//!   syntax, as the former `skip_type_syntax!` visitors; when every active
//!   rule is runtime-only the pass does not walk that syntax at all.
//!
//! Every rule writes into its own [`ScriptLintResult`], and callers merge those
//! in rule order, so diagnostics, their order and fixes are unchanged.

use oxc_allocator::{Address, GetAddress};
use oxc_ast::ast::{
    Expression, FunctionBody, Program, Statement, TSClassImplements, TSIndexSignature,
    TSInterfaceDeclaration, TSType, TSTypeAliasDeclaration, TSTypeAnnotation,
    TSTypeParameterDeclaration, TSTypeParameterInstantiation,
};
use oxc_ast::{AstKind, AstType};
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

/// The node events one script rule reads during a [`ScriptPass`].
pub(crate) trait NodeRule<'a> {
    /// Kinds whose `enter` events this rule handles.
    const ENTER: &'static [AstType];
    /// Kinds whose `leave` events this rule handles.
    const LEAVE: &'static [AstType] = &[];
    /// The rule reads no TypeScript type syntax.
    const RUNTIME_ONLY: bool;

    fn enter(&mut self, kind: AstKind<'a>, result: &mut ScriptLintResult) -> Walk {
        let _ = (kind, result);
        Walk::Children
    }

    fn leave(&mut self, kind: AstKind<'a>, result: &mut ScriptLintResult) {
        let _ = (kind, result);
    }

    /// Runs after the traversal, where a visitor's caller reported what the
    /// walk collected.
    fn finish(&mut self, result: &mut ScriptLintResult) {
        let _ = result;
    }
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
            fn interest(&self) -> (&'static [AstType], &'static [AstType], bool) {
                match &self.0 {
                    $(PassRuleState::$variant(_) => (
                        <$state as NodeRule<'a>>::ENTER,
                        <$state as NodeRule<'a>>::LEAVE,
                        <$state as NodeRule<'a>>::RUNTIME_ONLY,
                    ),)+
                    PassRuleState::Lifetime(never, _) => match *never {},
                }
            }

            #[inline]
            fn enter(&mut self, kind: AstKind<'a>, result: &mut ScriptLintResult) -> Walk {
                match &mut self.0 {
                    $(PassRuleState::$variant(state) => NodeRule::enter(state, kind, result),)+
                    PassRuleState::Lifetime(never, _) => match *never {},
                }
            }

            #[inline]
            fn leave(&mut self, kind: AstKind<'a>, result: &mut ScriptLintResult) {
                match &mut self.0 {
                    $(PassRuleState::$variant(state) => NodeRule::leave(state, kind, result),)+
                    PassRuleState::Lifetime(never, _) => match *never {},
                }
            }

            fn finish(&mut self, result: &mut ScriptLintResult) {
                match &mut self.0 {
                    $(PassRuleState::$variant(state) => NodeRule::finish(state, result),)+
                    PassRuleState::Lifetime(never, _) => match *never {},
                }
            }
        }
    };
}

pass_rules! {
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
        program: &Program<'a>,
        result: &mut ScriptLintResult,
    ) {
        let mut pass = Self::new();
        pass.add(rule);
        for rule_result in pass.run(Root::Program(program)) {
            result.extend(rule_result);
        }
    }

    /// Run one rule state over `root` and hand it back with its diagnostics,
    /// for rules that walk a subtree and then read what they collected. A
    /// pass returns every rule as the variant it was added as, so this is
    /// always `Some`.
    pub(crate) fn walk<S>(state: S, root: Root<'_, 'a>) -> Option<(S, ScriptLintResult)>
    where
        S: Into<PassRule<'a>> + TryFrom<PassRule<'a>>,
    {
        let mut pass = Self::new();
        pass.add(state);
        let (rule, result) = pass.run_rules(root).pop()?;
        Some((S::try_from(rule).ok()?, result))
    }

    /// Run one rule state over `root` for its effects, such as a state that
    /// writes into a borrowed result.
    pub(crate) fn visit(state: impl Into<PassRule<'a>>, root: Root<'_, 'a>) {
        let mut pass = Self::new();
        pass.add(state);
        pass.run(root);
    }

    /// Walk `statements` in order for one rule state, calling `before` with
    /// that state ahead of each statement, for rules that read their own
    /// progress between top-level statements.
    pub(crate) fn walk_statements<S>(
        state: S,
        statements: &[Statement<'a>],
        mut before: impl FnMut(&mut S, &Statement<'a>),
    ) -> Option<(S, ScriptLintResult)>
    where
        S: Into<PassRule<'a>> + TryFrom<PassRule<'a>>,
        PassRule<'a>: StateMut<S>,
    {
        let mut rules = vec![state.into()];
        let mut results = vec![ScriptLintResult::default()];
        let mut walker = Walker::new(&mut rules, &mut results);
        for statement in statements {
            if let Some(state) = walker.rules.first_mut().and_then(StateMut::state_mut) {
                before(state, statement);
            }
            walker.visit_statement(statement);
        }
        for (rule, result) in walker.rules.iter_mut().zip(walker.results.iter_mut()) {
            rule.finish(result);
        }
        let rule = rules.pop()?;
        Some((S::try_from(rule).ok()?, results.pop()?))
    }

    /// Walk `root` once for every added rule.
    pub(crate) fn run(self, root: Root<'_, 'a>) -> Vec<ScriptLintResult> {
        self.run_rules(root)
            .into_iter()
            .map(|(_, result)| result)
            .collect()
    }

    fn run_rules(mut self, root: Root<'_, 'a>) -> Vec<(PassRule<'a>, ScriptLintResult)> {
        let mut results = Vec::with_capacity(self.rules.len());
        results.resize_with(self.rules.len(), ScriptLintResult::default);
        // Rules beyond one bit table take further traversals of the same tree.
        for (rules, results) in self
            .rules
            .chunks_mut(MAX_RULES)
            .zip(results.chunks_mut(MAX_RULES))
        {
            let mut walker = Walker::new(rules, results);
            root.walk(&mut walker);
            for (rule, result) in walker.rules.iter_mut().zip(walker.results.iter_mut()) {
                rule.finish(result);
            }
        }
        self.rules.into_iter().zip(results).collect()
    }
}

/// Where a [`ScriptPass`] starts walking.
#[derive(Clone, Copy)]
pub(crate) enum Root<'r, 'a> {
    Program(&'r Program<'a>),
    Expression(&'r Expression<'a>),
    Statements(&'r [Statement<'a>]),
    FunctionBody(&'r FunctionBody<'a>),
}

impl<'a> Root<'_, 'a> {
    fn walk(self, walker: &mut Walker<'_, 'a>) {
        match self {
            Root::Program(program) => walker.visit_program(program),
            Root::Expression(expression) => walker.visit_expression(expression),
            Root::Statements(statements) => {
                for statement in statements {
                    walker.visit_statement(statement);
                }
            }
            Root::FunctionBody(body) => walker.visit_function_body(body),
        }
    }
}

/// A rule skipping the subtree of one node until that node's `leave`.
struct Skipped {
    rule: u64,
    ty: AstType,
    address: Address,
}

struct Walker<'p, 'a> {
    rules: &'p mut [PassRule<'a>],
    results: &'p mut [ScriptLintResult],
    enter: [u64; KINDS],
    leave: [u64; KINDS],
    runtime_only: u64,
    skipping: u64,
    skipped: Vec<Skipped>,
    type_depth: u32,
}

impl<'p, 'a> Walker<'p, 'a> {
    fn new(rules: &'p mut [PassRule<'a>], results: &'p mut [ScriptLintResult]) -> Self {
        let mut walker = Self {
            rules,
            results,
            enter: [0; KINDS],
            leave: [0; KINDS],
            runtime_only: 0,
            skipping: 0,
            skipped: Vec::new(),
            type_depth: 0,
        };
        for (index, rule) in walker.rules.iter().enumerate() {
            let bit = 1u64 << index;
            let (enter, leave, runtime_only) = rule.interest();
            for &ty in enter {
                walker.enter[ty as usize] |= bit;
            }
            for &ty in leave {
                walker.leave[ty as usize] |= bit;
            }
            if runtime_only {
                walker.runtime_only |= bit;
            }
        }
        walker
    }

    #[inline]
    fn listening(&self, table: u64) -> u64 {
        let mask = table & !self.skipping;
        if self.type_depth > 0 {
            mask & !self.runtime_only
        } else {
            mask
        }
    }

    /// Whether any rule still reads TypeScript type syntax here.
    #[inline]
    fn reads_types(&self) -> bool {
        let all = if self.rules.len() == MAX_RULES {
            u64::MAX
        } else {
            (1u64 << self.rules.len()) - 1
        };
        all & !self.runtime_only & !self.skipping != 0
    }

    #[inline]
    fn in_type_syntax(&mut self, walk: impl FnOnce(&mut Self)) {
        if !self.reads_types() {
            return;
        }
        self.type_depth += 1;
        walk(self);
        self.type_depth -= 1;
    }
}

impl<'a> Visit<'a> for Walker<'_, 'a> {
    #[inline]
    fn enter_node(&mut self, kind: AstKind<'a>) {
        let mut rules = self.listening(self.enter[kind.ty() as usize]);
        while rules != 0 {
            let index = rules.trailing_zeros() as usize;
            rules &= rules - 1;
            if let (Some(rule), Some(result)) =
                (self.rules.get_mut(index), self.results.get_mut(index))
                && rule.enter(kind, result) == Walk::Skip
            {
                self.skipping |= 1 << index;
                self.skipped.push(Skipped {
                    rule: 1 << index,
                    ty: kind.ty(),
                    address: kind.address(),
                });
            }
        }
    }

    #[inline]
    fn leave_node(&mut self, kind: AstKind<'a>) {
        let ty = kind.ty();
        let mut rules = self.listening(self.leave[ty as usize]);
        while rules != 0 {
            let index = rules.trailing_zeros() as usize;
            rules &= rules - 1;
            if let (Some(rule), Some(result)) =
                (self.rules.get_mut(index), self.results.get_mut(index))
            {
                rule.leave(kind, result);
            }
        }
        if !self.skipped.is_empty() {
            let address = kind.address();
            while let Some(top) = self.skipped.last()
                && top.ty == ty
                && top.address == address
            {
                self.skipping &= !top.rule;
                self.skipped.pop();
            }
        }
    }

    fn visit_ts_type(&mut self, it: &TSType<'a>) {
        self.in_type_syntax(|walker| walk::walk_ts_type(walker, it));
    }

    fn visit_ts_type_annotation(&mut self, it: &TSTypeAnnotation<'a>) {
        self.in_type_syntax(|walker| walk::walk_ts_type_annotation(walker, it));
    }

    fn visit_ts_type_parameter_declaration(&mut self, it: &TSTypeParameterDeclaration<'a>) {
        self.in_type_syntax(|walker| walk::walk_ts_type_parameter_declaration(walker, it));
    }

    fn visit_ts_type_parameter_instantiation(&mut self, it: &TSTypeParameterInstantiation<'a>) {
        self.in_type_syntax(|walker| walk::walk_ts_type_parameter_instantiation(walker, it));
    }

    fn visit_ts_type_alias_declaration(&mut self, it: &TSTypeAliasDeclaration<'a>) {
        self.in_type_syntax(|walker| walk::walk_ts_type_alias_declaration(walker, it));
    }

    fn visit_ts_interface_declaration(&mut self, it: &TSInterfaceDeclaration<'a>) {
        self.in_type_syntax(|walker| walk::walk_ts_interface_declaration(walker, it));
    }

    fn visit_ts_class_implements(&mut self, it: &TSClassImplements<'a>) {
        self.in_type_syntax(|walker| walk::walk_ts_class_implements(walker, it));
    }

    fn visit_ts_index_signature(&mut self, it: &TSIndexSignature<'a>) {
        self.in_type_syntax(|walker| walk::walk_ts_index_signature(walker, it));
    }
}
