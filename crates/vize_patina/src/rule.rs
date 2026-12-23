//! Rule trait and registry for lint rules.

mod dispatch_plan;
mod happy_path;
mod opt_in;

pub(crate) use dispatch_plan::{IndexedHookMask, IndexedRulePlans, LegacyTemplatePlan};

use crate::context::LintContext;
use crate::diagnostic::Severity;
use crate::markup::MarkupRule;
use crate::preset::LintPreset;
use std::borrow::Cow;
use std::sync::OnceLock;
use vize_relief::{DirectiveNode, ElementNode, ForNode, IfNode, InterpolationNode, RootNode};

/// Rule category for organization
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuleCategory {
    /// Essential rules (vue/essential) - prevent errors
    Essential,
    /// Strongly recommended rules (vue/strongly-recommended)
    StronglyRecommended,
    /// Recommended rules (vue/recommended)
    Recommended,
    /// Vapor mode specific rules
    Vapor,
    /// Musea (Art file / Storybook) specific rules
    Musea,
    /// Accessibility (a11y) rules
    Accessibility,
    /// HTML conformance rules
    HtmlConformance,
    /// Type-aware rules (require semantic analysis)
    TypeAware,
    /// Vue ecosystem integration rules (Nuxt, Vue Router, Pinia, vue-i18n, Void, and test utilities).
    Ecosystem,
}

/// Rule metadata
pub struct RuleMeta {
    /// Rule name (e.g., "vue/require-v-for-key")
    pub name: &'static str,
    /// Human-readable description
    pub description: &'static str,
    /// Rule category
    pub category: RuleCategory,
    /// Whether rule is auto-fixable
    pub fixable: bool,
    /// Default severity
    pub default_severity: Severity,
}

/// Legacy template callbacks a [`Rule`] implements.
///
/// The default keeps every callback for compatibility with external rules.
/// Built-in rules can narrow the set to avoid empty virtual calls.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RuleHooks(u8);

impl RuleHooks {
    /// No legacy template callbacks.
    pub const NONE: Self = Self(0);
    /// Template-root callback.
    pub const TEMPLATE: Self = Self(1 << 0);
    /// Element-entry callback.
    pub const ELEMENT: Self = Self(1 << 1);
    /// Element-exit callback.
    pub const EXIT: Self = Self(1 << 2);
    /// Directive callback.
    pub const DIRECTIVE: Self = Self(1 << 3);
    /// `v-for` callback.
    pub const FOR: Self = Self(1 << 4);
    /// `v-if` callback.
    pub const IF: Self = Self(1 << 5);
    /// Interpolation callback.
    pub const INTERPOLATION: Self = Self(1 << 6);
    /// Not a callback: keep the source range of each open `v-for` and `v-slot`
    /// for `LintContext::template_scope_of`.
    pub(crate) const SCOPES: Self = Self(1 << 7);
    /// Every legacy template callback.
    pub const ALL: Self = Self((1 << 7) - 1);

    /// Combine callback sets in a const expression.
    pub const fn union(self, other: Self) -> Self {
        Self(self.0 | other.0)
    }

    pub(crate) const fn contains(self, hook: Self) -> bool {
        self.0 & hook.0 != 0
    }
}

/// Rule trait for implementing lint rules
///
/// Rules implement visitor-like methods that are called during AST traversal.
/// Each method receives a mutable reference to LintContext for reporting diagnostics.
pub trait Rule: Send + Sync {
    /// Get rule metadata
    fn meta(&self) -> &'static RuleMeta;

    /// Legacy template callbacks implemented by this rule.
    fn template_hooks(&self) -> RuleHooks {
        RuleHooks::ALL
    }

    /// Borrow this actual configured instance's ordinary-SFC script callback.
    /// Names alone confer no capability. The existing shared parse supplies
    /// the Program; unprovided instances keep their original dispatch.
    fn as_sfc_script_rule(&self) -> Option<&dyn crate::rules::script::ScriptRule> {
        None
    }

    /// Borrow this configured instance's standalone-module AST callback.
    /// The module entry supplies its shared parse without claiming SFC ownership.
    fn as_module_script_rule(
        &self,
        _source: &str,
    ) -> Option<&dyn crate::rules::script::ScriptRule> {
        None
    }

    /// Project this rule onto the zero-copy markup IR, when it has a
    /// cross-backend [`MarkupRule`] implementation.
    ///
    /// Rules that also implement [`MarkupRule`] override this to return
    /// `Some(self)`, which lets the JSX/TSX lint path drive them directly over
    /// the borrow-based [`MarkupDocument`](crate::markup::MarkupDocument)
    /// projected from the OXC AST — no synthetic template reconstruction. Rules
    /// that return `None` (the default) have no JSX-capable entry point and are
    /// handled by the fallback lowering path instead.
    ///
    /// The returned reference borrows `self`, so the projection costs nothing.
    fn as_markup_rule(&self) -> Option<&dyn MarkupRule> {
        None
    }

    /// This actual registered instance's native bare-template callback.
    /// A metadata name does not confer this capability. Unprovided enabled
    /// instances refuse the opt-in native route, including custom namesakes.
    fn as_native_template_rule(&self) -> Option<&dyn crate::native::template::NativeTemplateRule> {
        None
    }

    /// This configured instance's original template-only SFC capability.
    /// Bare-template or setup capabilities do not confer this distinct owner.
    fn as_native_sfc_template_rule(
        &self,
    ) -> Option<&dyn crate::native::sfc::NativeSfcTemplateRule> {
        None
    }

    /// Whether this (markup-capable) rule's JSX/TSX equivalent only materializes
    /// after lowering, so it must run over the **lowered** markup IR rather than
    /// the OXC projection.
    ///
    /// Most migrated rules are element/attribute/binding-shaped and run on the
    /// zero-cost OXC projection directly. A few are structural: `v-for`'s JSX
    /// form is `items.map(…)`, a JS *expression* with no markup until lowering
    /// turns it into a `ForNode`/list scope. Such a rule returns `true` so the
    /// JSX path drives its [`MarkupRule`] hooks over the lowered relief AST (via
    /// the same markup visitor, so reporting stays unified and single), instead
    /// of the OXC AST where the list shape is absent.
    ///
    /// Ignored unless [`Self::as_markup_rule`] is `Some`. No effect on Vue
    /// templates, where the directive shape is present pre-lowering.
    fn jsx_needs_lowering(&self) -> bool {
        false
    }

    /// Run on the full SFC source before template extraction.
    fn run_on_sfc<'a>(&self, _ctx: &mut LintContext<'a>) {}

    /// Run on template root node (called once per template)
    fn run_on_template<'a>(&self, _ctx: &mut LintContext<'a>, _root: &RootNode<'a>) {}

    /// Called when entering an element node
    fn enter_element<'a>(&self, _ctx: &mut LintContext<'a>, _element: &ElementNode<'a>) {}

    /// Called when exiting an element node
    fn exit_element<'a>(&self, _ctx: &mut LintContext<'a>, _element: &ElementNode<'a>) {}

    /// Called for each directive on an element
    fn check_directive<'a>(
        &self,
        _ctx: &mut LintContext<'a>,
        _element: &ElementNode<'a>,
        _directive: &DirectiveNode<'a>,
    ) {
    }

    /// Called for v-for nodes
    fn check_for<'a>(&self, _ctx: &mut LintContext<'a>, _for_node: &ForNode<'a>) {}

    /// Called for v-if nodes
    fn check_if<'a>(&self, _ctx: &mut LintContext<'a>, _if_node: &IfNode<'a>) {}

    /// Called for interpolation nodes {{ expr }}
    fn check_interpolation<'a>(
        &self,
        _ctx: &mut LintContext<'a>,
        _interpolation: &InterpolationNode<'a>,
    ) {
    }

    #[doc(hidden)]
    fn as_tsrx_spacing_rule(&self) -> Option<&crate::rules::vue::NoMultiSpaces> {
        None
    }
}

/// Registry holding all enabled lint rules
pub struct RuleRegistry {
    rules: Vec<Box<dyn Rule>>,
    rule_names: Vec<&'static str>,
    has_exit_element_rules: bool,
    /// Prefix before the unmodified built-in ecosystem suffix.
    ecosystem_template_prefix: Option<usize>,
    /// [`Self::markup_ranks_named`] for the first name list asked, until a
    /// rule is registered or replaced.
    named_markup_ranks: OnceLock<(&'static [&'static str], Vec<usize>)>,
    /// Legacy visitor ranks and callback masks paired with the first named SFC
    /// facade plan. Preset-backed linters reuse this plan for every file.
    named_legacy_template_plan: OnceLock<(&'static [&'static str], usize, LegacyTemplatePlan)>,
}

impl RuleRegistry {
    const ESSENTIAL_CAPACITY: usize = 32;
    const HAPPY_PATH_CAPACITY: usize = 90;
    /// Create the default registry of built-in template rules.
    pub fn new() -> Self {
        Self {
            rules: Vec::new(),
            rule_names: Vec::new(),
            has_exit_element_rules: true,
            ecosystem_template_prefix: None,
            named_markup_ranks: OnceLock::new(),
            named_legacy_template_plan: OnceLock::new(),
        }
    }

    #[inline]
    fn with_capacity(capacity: usize) -> Self {
        Self {
            rules: Vec::with_capacity(capacity),
            rule_names: Vec::with_capacity(capacity),
            has_exit_element_rules: false,
            ecosystem_template_prefix: None,
            named_markup_ranks: OnceLock::new(),
            named_legacy_template_plan: OnceLock::new(),
        }
    }

    /// Register a rule
    pub fn register(&mut self, rule: Box<dyn Rule>) {
        self.ecosystem_template_prefix = None;
        self.named_markup_ranks = OnceLock::new();
        self.named_legacy_template_plan = OnceLock::new();
        self.rule_names.push(rule.meta().name);
        self.rules.push(rule);
    }

    pub(crate) fn replace(&mut self, rule: Box<dyn Rule>) {
        self.named_markup_ranks = OnceLock::new();
        self.named_legacy_template_plan = OnceLock::new();
        let rule_name = rule.meta().name;
        if let Some(index) = self.rule_names.iter().position(|name| *name == rule_name)
            && let Some(slot) = self.rules.get_mut(index)
        {
            // A rule ahead of the ecosystem suffix leaves that suffix unmodified.
            if self
                .ecosystem_template_prefix
                .is_some_and(|prefix| index >= prefix)
            {
                self.ecosystem_template_prefix = None;
            }
            *slot = rule;
            return;
        }
        self.register(rule);
    }

    /// Register a rule, retaining compatibility with the legacy `add` API.
    pub fn add(&mut self, rule: Box<dyn Rule>) {
        self.register(rule);
    }

    /// Available only while the constructor-owned ecosystem suffix is intact.
    pub(crate) fn ecosystem_template_prefix(&self) -> Option<usize> {
        self.ecosystem_template_prefix
    }

    /// Return registered rules in evaluation order.
    pub fn rules(&self) -> &[Box<dyn Rule>] {
        &self.rules
    }

    /// Return stable identifiers for registered rules in evaluation order.
    pub fn rule_names(&self) -> &[&'static str] {
        &self.rule_names
    }

    /// Return whether any rule needs the element-exit traversal hook.
    pub fn has_exit_element_rules(&self) -> bool {
        self.has_exit_element_rules
    }

    pub(crate) fn mark_has_exit_element_rules(&mut self) {
        self.has_exit_element_rules = true;
    }

    /// Return whether a rule with `name` is registered.
    pub fn has_rule(&self, name: &str) -> bool {
        self.rule_names.contains(&name)
    }

    pub(crate) fn take_matching(self, wanted: &[&str]) -> Vec<Box<dyn Rule>> {
        self.rule_names
            .into_iter()
            .zip(self.rules)
            .filter(|(name, _)| wanted.contains(name))
            .map(|(_, rule)| rule)
            .collect()
    }

    /// Ranks, in registry order, of the rules named in `names` that expose
    /// a [`MarkupRule`] projection. Only rule identity decides it, so the
    /// answer for a lint-run-long name list is computed once.
    pub(crate) fn markup_ranks_named(&self, names: &'static [&'static str]) -> Cow<'_, [usize]> {
        let compute = || {
            self.rules
                .iter()
                .zip(&self.rule_names)
                .enumerate()
                .filter(|(_, (rule, name))| rule.as_markup_rule().is_some() && names.contains(name))
                .map(|(rank, _)| rank)
                .collect::<Vec<_>>()
        };
        let (list, ranks) = self.named_markup_ranks.get_or_init(|| (names, compute()));
        if std::ptr::eq(*list, names) {
            Cow::Borrowed(ranks)
        } else {
            Cow::Owned(compute())
        }
    }

    /// Legacy ranks and exact callback masks beside one named markup facade.
    /// The full preset path is stable across files, so retain its plan beside
    /// the registry instead of rebuilding seven masks for every SFC.
    pub(crate) fn legacy_template_plan_named(
        &self,
        count: usize,
        names: &'static [&'static str],
    ) -> Cow<'_, LegacyTemplatePlan> {
        let compute = || {
            let facade_ranks = self.markup_ranks_named(names);
            LegacyTemplatePlan::new(&self.rules, count, &facade_ranks)
        };
        let (list, cached_count, plan) = self
            .named_legacy_template_plan
            .get_or_init(|| (names, count, compute()));
        if std::ptr::eq(*list, names) && *cached_count == count {
            Cow::Borrowed(plan)
        } else {
            Cow::Owned(compute())
        }
    }

    /// Whether any registered rule exposes a [`MarkupRule`] projection.
    pub fn has_markup_rules(&self) -> bool {
        self.rules
            .iter()
            .any(|rule| rule.as_markup_rule().is_some())
    }

    /// Create a registry for a named preset.
    pub fn with_preset(preset: LintPreset) -> Self {
        match preset {
            LintPreset::HappyPath => Self::with_happy_path(),
            LintPreset::Opinionated => Self::with_opinionated(),
            LintPreset::Essential => Self::with_essential(),
            LintPreset::Incremental => Self::with_incremental(),
            LintPreset::Ecosystem => Self::with_ecosystem(),
            LintPreset::Nuxt => Self::with_nuxt(),
        }
    }

    /// Create an empty registry for host-driven, rule-by-rule adoption.
    pub fn with_incremental() -> Self {
        Self::with_capacity(0)
    }

    /// Create a registry containing rules that are exposed only for explicit
    /// opt-in. These rules do not belong to any preset.
    pub fn with_opt_in_rules() -> Self {
        let mut registry = Self::with_capacity(16);
        registry.register_opt_in_rules();
        registry
    }

    /// Register explicit opt-in rules into an existing registry.
    pub fn register_opt_in_rules(&mut self) {
        opt_in::register(self);
    }

    /// Backward-compatible alias for the default preset.
    pub fn with_recommended() -> Self {
        Self::with_happy_path()
    }

    /// Create registry with only essential rules.
    pub fn with_essential() -> Self {
        let mut registry = Self::with_capacity(Self::ESSENTIAL_CAPACITY);
        // Vue Essential Rules only
        registry.register(Box::new(crate::rules::vue::CommentDirective));
        registry.register(Box::new(crate::rules::vue::RequireVForKey));
        registry.register(Box::new(crate::rules::vue::ValidVFor));
        registry.register(Box::new(crate::rules::vue::NoUseVIfWithVFor));
        registry.register(Box::new(crate::rules::vue::NoUnusedVars::default()));
        registry.register(Box::new(crate::rules::vue::NoUnusedComponents::default()));
        registry.register(Box::new(crate::rules::vue::NoMutatingProps::default()));
        registry.register(Box::new(crate::rules::vue::NoDuplicateAttributes::default()));
        registry.register(Box::new(crate::rules::vue::NoTemplateKey));
        registry.register(Box::new(crate::rules::vue::NoTextareaMustache));
        registry.register(Box::new(crate::rules::vue::ValidVElse));
        registry.register(Box::new(crate::rules::vue::ValidVIf));
        registry.register(Box::new(crate::rules::vue::ValidVOn));
        registry.register(Box::new(crate::rules::vue::ValidVBind));
        registry.register(Box::new(crate::rules::vue::ValidVModel));
        registry.register(Box::new(crate::rules::vue::ValidVShow));
        registry.register(Box::new(crate::rules::vue::NoDupeVElseIf));
        registry.register(Box::new(
            crate::rules::vue::NoReservedComponentNames::default(),
        ));
        registry.register(Box::new(crate::rules::vue::ValidVSlot));
        registry.register(Box::new(
            crate::rules::vue::MultiWordComponentNames::default(),
        ));
        registry.register(Box::new(crate::rules::vue::NoChildContent));
        registry.register(Box::new(crate::rules::vue::ValidAttributeName));
        registry.register(Box::new(crate::rules::vue::NoVTextVHtmlOnComponent));
        registry.register(Box::new(crate::rules::vue::RequireComponentIs));
        registry.register(Box::new(crate::rules::vue::NoUselessTemplateAttributes));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedSlotAttribute));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedVBindSync));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedVOnNativeModifier));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedSlotScopeAttribute));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedScopeAttribute));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedVOnNumberModifiers));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedFunctionalTemplate));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedFilter));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedHtmlElementIs));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedInlineTemplate));
        registry.register(Box::new(crate::rules::vue::NoDeprecatedRouterLinkTagProp));
        crate::rules::vue::register_valid_directives(&mut registry);
        registry.register(Box::new(crate::rules::vue::UseVOnExact));
        registry.register(Box::new(crate::rules::vue::NoNonComponentKeepAliveChild));

        // Security Rules
        registry.register(Box::new(crate::rules::vue::NoVHtml::default()));
        registry.register(Box::new(crate::rules::vue::NoUnsafeUrl));

        // HTML Conformance (essential)
        registry.register(Box::new(crate::rules::html::IdDuplication));
        registry
    }

    /// Create registry with the strongest built-in preset enabled.
    pub fn with_opinionated() -> Self {
        let mut registry = Self::with_happy_path();
        crate::rules::opinionated::register(&mut registry);
        registry
    }

    /// Create registry with broad defaults plus ecosystem integration rules.
    pub fn with_ecosystem() -> Self {
        let mut registry = Self::with_happy_path();
        let prefix = registry.rules.len();
        crate::rules::ecosystem::register(&mut registry);
        registry.ecosystem_template_prefix = Some(prefix);
        registry
    }

    /// Create registry with all available rules (including opt-in).
    pub fn with_all() -> Self {
        let mut registry = Self::with_opinionated();
        crate::rules::ecosystem::register_all(&mut registry);
        registry
    }

    /// Create registry with Nuxt-friendly rules (auto-imports enabled).
    pub fn with_nuxt() -> Self {
        let mut registry = Self::with_happy_path();
        crate::rules::register_nuxt(&mut registry);
        registry
    }
}

impl Default for RuleRegistry {
    fn default() -> Self {
        Self::with_preset(LintPreset::default())
    }
}
