//! Linter configuration and result types.
//!
//! Defines the `LintResult` output type and the `Linter` struct with its
//! builder-pattern configuration methods.

#[cfg(not(target_arch = "wasm32"))]
use super::corsa_session_pool::CorsaSessionPool;
use super::script_rules::ActiveScriptRules;
use crate::{preset::LintPreset, registry::RuleRegistry, rules::musea::PreferDesignTokensConfig};
use std::path::PathBuf;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::Mutex;
use vize_ast::options::CustomElementMatcher;
use vize_i18n::Locale;
use vize_linter_rule::{
    diagnostic::{HelpLevel, Severity},
    lint_result::LintResult,
};
use vize_shared_lib::{FxHashMap, FxHashSet, String};

mod constructors;

/// Main linter struct.
///
/// The linter is designed for high performance:
/// - Uses arena allocation for AST and context
/// - Pre-allocates vectors with expected capacity
/// - Minimizes allocations during traversal
pub struct Linter {
    /// Preset used to seed the rule registry, when applicable.
    pub(crate) preset: Option<LintPreset>,
    pub(crate) registry: RuleRegistry,
    /// Estimated initial allocator capacity (in bytes).
    pub(crate) initial_capacity: usize,
    /// Locale for i18n messages.
    pub(crate) locale: Locale,
    /// Optional set of enabled rule names (if None, all rules are enabled).
    pub(crate) enabled_rules: Option<FxHashSet<String>>,
    /// Rule names disabled by host configuration.
    pub(crate) disabled_rules: FxHashSet<String>,
    /// Rule-level severity overrides from host configuration.
    pub(crate) severity_overrides: FxHashMap<String, Severity>,
    /// Help display level.
    pub(crate) help_level: HelpLevel,
    /// The same declarative or static custom-element policy used by the compiler.
    pub(crate) custom_elements: CustomElementMatcher,
    /// Source comments must not suppress diagnostics.
    pub(crate) no_inline_config: bool,
    /// Report template disable pragmas that suppressed nothing.
    pub(crate) report_unused_disable_directives: bool,
    /// Built-in script rules enabled for this linter.
    pub(crate) script_rules: &'static [&'static str],
    /// The entries of `script_rules` this linter runs.
    pub(crate) active_script_rules: ActiveScriptRules,
    /// Project-wide Vapor mode, when selected by the host.
    pub(crate) vapor_mode: bool,
    /// Original host requests retained for native constructor/profile admission.
    pub(crate) requested_vue_version: Option<vize_shared_lib::config::VueVersion>,
    pub(crate) requested_vapor_mode: Option<bool>,
    /// Vapor-only script rules the host selected by name.
    pub(crate) explicit_vapor_rules: Vec<&'static str>,
    /// Project-configured replacements for configurable built-in script rules,
    /// keyed by rule name. When present, the configured instance runs in place
    /// of the static registry singleton (see `script/no-restricted-globals` and
    /// `script/no-restricted-members`, #1891).
    pub(crate) script_rule_overrides:
        FxHashMap<&'static str, Box<dyn crate::rules::script::ScriptRule>>,
    /// Built-in `css/*` rules enabled for this linter.
    pub(crate) css_rules: &'static [&'static str],
    /// Built-in `musea/*` rules enabled for this linter.
    pub(crate) musea_rules: &'static [&'static str],
    /// Optional design-token data for `musea/prefer-design-tokens`.
    pub(crate) musea_design_tokens: Option<PreferDesignTokensConfig>,
    /// Whether native type-aware lint rules may run.
    pub(crate) type_aware_enabled: bool,
    pub(crate) strict_boolean_options: vize_shared_lib::config::StrictBooleanExpressionsOptions,
    /// `linter.ruleOptions` for the typescript-eslint type-aware rules.
    pub(crate) type_aware_options: vize_shared_lib::config::TypeAwareRuleOptions,
    /// Live native Corsa sessions, one per project root and tsconfig.
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) native_corsa: CorsaSessionPool,
    /// Authored TypeScript project configurations already admitted for this lint run.
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) type_aware_project_configs: Mutex<FxHashMap<PathBuf, Option<String>>>,
    /// Parsed project-reference ownership shared by every file in this lint run.
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) type_aware_project_ownership: Mutex<vize_typechecker_config::TsconfigOwnershipCache>,
    /// Invalid project configurations whose run-level diagnostic was already emitted.
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) reported_type_aware_project_configs: Mutex<FxHashSet<PathBuf>>,
    /// Optional configured Corsa executable for type-aware lint.
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) corsa_path: Option<PathBuf>,
    /// Optional project config selected by `typeChecker.tsconfig`.
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) type_aware_tsconfig: Option<PathBuf>,
    /// One disk view for imported macro types, shared by every file this
    /// linter lints. `None` gives each file a fresh view.
    pub(crate) type_sources: Option<TypeSources>,
}

impl Linter {
    pub(crate) fn apply_diagnostic_policy(&self, mut result: LintResult) -> LintResult {
        if self.help_level != HelpLevel::Full {
            for diagnostic in &mut result.diagnostics {
                diagnostic.help = diagnostic
                    .help
                    .take()
                    .and_then(|help| self.help_level.process(help.as_str()));
            }
        }
        result
    }

    /// Apply custom elements from an already-loaded compiler configuration.
    /// This neither enables a rule nor evaluates project configuration.
    #[inline]
    pub fn with_custom_elements(mut self, matcher: CustomElementMatcher) -> Self {
        self.custom_elements = matcher;
        self
    }

    /// Set the initial allocator capacity.
    #[inline]
    pub fn with_capacity(mut self, capacity: usize) -> Self {
        self.initial_capacity = capacity;
        self
    }

    /// Set the locale for i18n messages.
    #[inline]
    pub fn with_locale(mut self, locale: Locale) -> Self {
        self.locale = locale;
        self
    }

    /// Disable selected rules while preserving the active preset.
    #[inline]
    pub fn with_disabled_rules(mut self, rules: Vec<String>) -> Self {
        self.disabled_rules = rules.into_iter().collect();
        self.active_script_rules = Default::default();
        self
    }

    /// Apply rule-level severity overrides from host configuration.
    #[inline]
    pub fn with_rule_severity_overrides(mut self, rules: Vec<(String, Severity)>) -> Self {
        self.severity_overrides.extend(rules);
        self
    }

    /// Register an extra rule if the active preset did not already include it.
    #[inline]
    pub fn with_rule(mut self, rule: Box<dyn vize_linter_rule::rule::Rule>) -> Self {
        let rule_name = rule.meta().name;
        if is_type_rule(rule_name) {
            self.type_aware_enabled = true;
        }
        if !self.registry.has_rule(rule_name) {
            self.registry.register(rule);
            self.registry.mark_has_exit_element_rules();
        }
        self
    }

    /// Set the help display level.
    #[inline]
    pub fn with_help_level(mut self, level: HelpLevel) -> Self {
        self.help_level = level;
        self
    }

    /// Ignore `eslint-disable` comments in the files this linter checks.
    #[inline]
    pub fn with_no_inline_config(mut self, enabled: bool) -> Self {
        self.no_inline_config = enabled;
        self
    }

    /// Report accepted suppression comments that suppressed no final
    /// diagnostic, as `vue/comment-directive` errors.
    #[inline]
    pub fn with_report_unused_disable_directives(mut self, enabled: bool) -> Self {
        self.report_unused_disable_directives = enabled;
        self
    }

    /// Allow native type-aware lint rules to run.
    ///
    /// Keeping this separate from rule membership preserves zero-cost defaults:
    /// presets may contain `type/*` rules, but Patina will not parse SFCs for
    /// Corsa-backed checks or start Corsa unless hosts explicitly opt in.
    #[inline]
    pub fn with_type_aware_lint(mut self, enabled: bool) -> Self {
        self.type_aware_enabled = enabled;
        self
    }

    /// Set the Corsa executable used by native type-aware lint rules.
    #[cfg(not(target_arch = "wasm32"))]
    #[inline]
    pub fn with_corsa_path(mut self, path: Option<PathBuf>) -> Self {
        self.corsa_path = path;
        self
    }

    /// Select the TypeScript project used by native type-aware lint rules.
    #[cfg(not(target_arch = "wasm32"))]
    #[inline]
    pub fn with_type_aware_tsconfig(mut self, path: Option<PathBuf>) -> Self {
        self.type_aware_tsconfig = path;
        self
    }

    /// Read each file that imported macro types reach at most once for this
    /// linter's lifetime, instead of once per linted SFC. Only for hosts whose
    /// sources do not change while the linter lives, such as one CLI run.
    /// Relative filenames name files under the working directory at this call.
    #[inline]
    pub fn with_run_scoped_type_sources(mut self) -> Self {
        self.type_sources = Some(TypeSources::Owned(Box::new(
            vize_linter_rule::type_sources::RunTypeSources::for_current_dir(),
        )));
        self
    }

    /// [`Self::with_run_scoped_type_sources`] with a view other linters of the
    /// same run share, for hosts that create a linter per file.
    #[inline]
    pub fn with_shared_type_sources(mut self, sources: &'static SharedTypeSources) -> Self {
        self.type_sources = Some(TypeSources::Shared(&sources.0));
        self
    }

    /// The disk view imported macro types resolve against, when shared.
    #[inline]
    pub(crate) fn run_type_sources(
        &self,
    ) -> Option<&vize_linter_rule::type_sources::RunTypeSources> {
        self.type_sources.as_ref().map(TypeSources::get)
    }

    /// Where an SFC's imported macro types resolve, when a rule needs them.
    #[inline]
    pub(crate) fn macro_type_resolution<'a>(
        &'a self,
        filename: &'a str,
    ) -> Option<vize_linter_rule::descriptor_analysis::MacroTypeResolution<'a>> {
        self.has_resolved_macro_type_demand().then(|| {
            vize_linter_rule::descriptor_analysis::MacroTypeResolution::new(
                self.run_type_sources(),
                filename,
            )
        })
    }

    /// [`Self::macro_type_resolution`] for an SFC whose script setup may declare
    /// typed macros. Resolving reads the project's tsconfig and the script's
    /// imports from disk, and only typed macros contribute to the result; a
    /// rule that needs the world anyway still builds it on demand.
    #[inline]
    pub(crate) fn sfc_macro_type_resolution<'a>(
        &'a self,
        descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
        filename: &'a str,
    ) -> Option<vize_linter_rule::descriptor_analysis::MacroTypeResolution<'a>> {
        self.macro_type_resolution(filename)
            .filter(|_| descriptor_may_have_typed_macros(descriptor))
    }

    /// Get the current locale.
    #[inline]
    pub fn locale(&self) -> Locale {
        self.locale
    }

    /// Check if a rule is enabled.
    #[inline]
    pub fn is_rule_enabled(&self, rule_name: &str) -> bool {
        if self.disabled_rules.contains(rule_name) {
            return false;
        }
        match &self.enabled_rules {
            Some(set) => set.contains(rule_name),
            None => true,
        }
    }

    /// Whether this concrete lint plan could emit `rule_name`. Suppression
    /// usage and unused reporting must consult the same selected producers.
    pub(crate) fn can_report_suppression_rule(&self, rule_name: &str) -> bool {
        self.is_rule_enabled(rule_name)
            && (self.registry.has_rule(rule_name)
                || self.script_rules.contains(&rule_name)
                || self.css_rules.contains(&rule_name)
                || self.musea_rules.contains(&rule_name))
    }

    /// Whether this lint plan owns unused suppression diagnostics.
    pub(crate) fn can_report_unused_directives(&self) -> bool {
        const RULE: &str = "vue/comment-directive";
        self.report_unused_disable_directives && !self.disabled_rules.contains(RULE)
    }

    /// Get the rule registry.
    #[inline]
    pub fn registry(&self) -> &RuleRegistry {
        &self.registry
    }

    /// Run `rule` in the place of the script rule called `name`.
    #[cfg(any(test, feature = "test-support"))]
    #[doc(hidden)]
    pub fn with_script_rule_override(
        mut self,
        name: &'static str,
        rule: Box<dyn crate::rules::script::ScriptRule>,
    ) -> Self {
        self.script_rule_overrides.insert(name, rule);
        self
    }

    /// Get all registered rules.
    #[inline]
    pub fn rules(&self) -> &[Box<dyn vize_linter_rule::rule::Rule>] {
        self.registry.rules()
    }

    /// Get all registered rule names.
    #[inline]
    pub(crate) fn rule_names(&self) -> &[&'static str] {
        self.registry.rule_names()
    }

    /// The enabled markup rules among the first `count` registry rules that
    /// `keep` admits, at their registry ranks: one [`MarkupRules`] walk's input.
    ///
    /// [`MarkupRules`]: vize_linter_rule::markup::MarkupRules
    pub(crate) fn markup_rules(
        &self,
        count: usize,
        keep: impl Fn(&'static str, &dyn vize_linter_rule::rule::Rule) -> bool,
    ) -> vize_shared_lib::SmallVec<[vize_linter_rule::markup::RankedMarkupRule<'_>; 96]> {
        self.registry
            .rules()
            .iter()
            .zip(self.rule_names().iter().copied())
            .take(count)
            .enumerate()
            .filter(|(_, (rule, name))| self.is_rule_enabled(name) && keep(name, rule.as_ref()))
            .filter_map(|(rank, (rule, _))| {
                rule.as_markup_rule()
                    .map(|rule| vize_linter_rule::markup::RankedMarkupRule::new(rank, rule))
            })
            .collect()
    }

    /// [`Self::markup_rules`] for the rules named in `names`, reading the
    /// registry's ranks for that list instead of scanning every rule.
    pub(crate) fn named_markup_rules(
        &self,
        count: usize,
        names: &'static [&'static str],
    ) -> vize_shared_lib::SmallVec<[vize_linter_rule::markup::RankedMarkupRule<'_>; 96]> {
        let rules = self.registry.rules();
        let rule_names = self.rule_names();
        self.registry
            .markup_ranks_named(names)
            .iter()
            .copied()
            .filter(|&rank| rank < count)
            .filter(|&rank| {
                rule_names
                    .get(rank)
                    .is_some_and(|name| self.is_rule_enabled(name))
            })
            .filter_map(|rank| {
                let rule = rules.get(rank)?.as_markup_rule()?;
                Some(vize_linter_rule::markup::RankedMarkupRule::new(rank, rule))
            })
            .collect()
    }

    /// Close type-aware sessions and delete this process's session directories.
    ///
    /// `vize lint` exits with `process::exit` when diagnostics fail, which skips
    /// `Drop`. Successful runs also keep the session until drop; callers finish
    /// the run here so `.vize/patina/session-*` does not outlive the command.
    pub fn finish_type_aware_lint(linters: &[Self], files: &[PathBuf]) {
        #[cfg(not(target_arch = "wasm32"))]
        {
            for linter in linters {
                linter.native_corsa.close_all();
                if let Ok(mut configs) = linter.type_aware_project_configs.lock() {
                    configs.clear();
                }
                if let Ok(mut ownership) = linter.type_aware_project_ownership.lock() {
                    *ownership = vize_typechecker_config::TsconfigOwnershipCache::default();
                }
                if let Ok(mut reported) = linter.reported_type_aware_project_configs.lock() {
                    reported.clear();
                }
            }
            super::corsa_session::remove_finished_process_sessions(files);
        }
        #[cfg(target_arch = "wasm32")]
        {
            let _ = (linters, files);
        }
    }
}

impl Default for Linter {
    fn default() -> Self {
        Self::new()
    }
}

pub(super) fn is_type_rule(rule_name: &str) -> bool {
    rule_name.starts_with("type/")
}

/// Whether the script setup may declare a typed `defineProps`, `defineEmits`,
/// `defineSlots` or `defineModel`, the macros whose types resolve across files.
pub(crate) fn descriptor_may_have_typed_macros(
    descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
) -> bool {
    descriptor.script_setup.as_ref().is_some_and(|block| {
        let source = block.content.as_ref();
        source.contains('<')
            && ["defineProps", "defineEmits", "defineSlots", "defineModel"]
                .iter()
                .any(|name| source.contains(name))
    })
}

/// A linter's disk view for imported macro types: its own, or one its run shares.
pub(crate) enum TypeSources {
    Owned(Box<vize_linter_rule::type_sources::RunTypeSources>),
    Shared(&'static vize_linter_rule::type_sources::RunTypeSources),
}

impl TypeSources {
    fn get(&self) -> &vize_linter_rule::type_sources::RunTypeSources {
        match self {
            Self::Owned(sources) => sources,
            Self::Shared(sources) => sources,
        }
    }
}

/// One run's disk view for imported macro types, for the linters of that run
/// to share. While it lives it holds the process-wide type-resolution batch
/// open, so it is only for hosts whose sources do not change while it lives:
/// one kept in a `static` needs a process that ends with its run.
pub struct SharedTypeSources(vize_linter_rule::type_sources::RunTypeSources);

impl SharedTypeSources {
    /// A view whose relative filenames name files under the current working
    /// directory.
    pub fn for_current_dir() -> Self {
        Self(vize_linter_rule::type_sources::RunTypeSources::for_current_dir())
    }
}
