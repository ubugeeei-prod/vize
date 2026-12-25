//! The rules a linter runs, in evaluation order.

mod dispatch_plan;
mod happy_path;
mod opt_in;

pub(crate) use dispatch_plan::{IndexedHookMask, IndexedRulePlans, LegacyTemplatePlan};

use crate::preset::LintPreset;
use std::borrow::Cow;
use std::sync::OnceLock;
use vize_linter_rule::rule::{Rule, RuleSink};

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
    ///
    /// [`MarkupRule`]: vize_linter_rule::markup::MarkupRule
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
    ///
    /// [`MarkupRule`]: vize_linter_rule::markup::MarkupRule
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

impl RuleSink for RuleRegistry {
    fn register(&mut self, rule: Box<dyn Rule>) {
        Self::register(self, rule);
    }

    fn replace(&mut self, rule: Box<dyn Rule>) {
        Self::replace(self, rule);
    }

    fn has_rule(&self, name: &str) -> bool {
        Self::has_rule(self, name)
    }

    fn mark_has_exit_element_rules(&mut self) {
        Self::mark_has_exit_element_rules(self);
    }
}
