//! Linter config model.

use serde::{Deserialize, Serialize};

use super::linter_execution::LinterExecutionOptions;
use super::linter_rule_options::{ConfigLintRuleOptions, TailwindSettings};
use crate::{FxHashMap, String};

const CATEGORY_LINT_MARKER_PREFIX: &str = "__vize_internal/category/";
const NO_INLINE_CONFIG_MARKER: &str = "__vize_internal/no-inline-config";
const REPORT_UNUSED_DISABLE_MARKER: &str = "__vize_internal/report-unused-disable-directives";
const TYPE_AWARE_LINT_MARKER: &str = "__vize_internal/type-aware-lint";

/// Per-rule lint severity.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LintRuleSeverity {
    Off,
    Warn,
    Error,
}

/// Linter settings shared by CLI and IDE linting.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct LinterConfig {
    pub enabled: bool,
    pub preset: Option<String>,
    pub rules: FxHashMap<String, LintRuleSeverity>,
}

/// Raw linter config with unstable config-only switches.
///
/// New typed config (here `rule_options`) lives on this internal struct rather
/// than the public [`LinterConfig`], so the public surface stays additively
/// stable for `cargo-semver-checks` (mirroring `type_aware`/`categories`).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(from = "RawLinterFields")]
pub(crate) struct RawLinterConfig {
    config: LinterConfig,
    type_aware: bool,
    strict_reactivity: bool,
    no_inline_config: Option<bool>,
    report_unused_disable_directives: Option<bool>,
    execution: LinterExecutionOptions,
    categories: FxHashMap<String, LintRuleSeverity>,
    rule_options: ConfigLintRuleOptions,
}

/// The authored `linter` object. `tailwind` travels inside the rule options so
/// `entries[]` scope it like any other rule option.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct RawLinterFields {
    #[serde(flatten)]
    config: LinterConfig,
    type_aware: bool,
    strict_reactivity: bool,
    no_inline_config: Option<bool>,
    report_unused_disable_directives: Option<bool>,
    #[serde(flatten)]
    execution: LinterExecutionOptions,
    categories: FxHashMap<String, LintRuleSeverity>,
    rule_options: ConfigLintRuleOptions,
    tailwind: Option<TailwindSettings>,
}

impl From<RawLinterFields> for RawLinterConfig {
    fn from(fields: RawLinterFields) -> Self {
        let mut rule_options = fields.rule_options;
        if let Some(settings) = fields.tailwind {
            rule_options.set_tailwind_settings(settings);
        }
        Self {
            config: fields.config,
            type_aware: fields.type_aware,
            strict_reactivity: fields.strict_reactivity,
            no_inline_config: fields.no_inline_config,
            report_unused_disable_directives: fields.report_unused_disable_directives,
            execution: fields.execution,
            categories: fields.categories,
            rule_options,
        }
    }
}

impl RawLinterConfig {
    pub(crate) fn execution(&self) -> LinterExecutionOptions {
        self.execution
    }

    /// Borrow the typed per-rule options parsed from this raw config.
    pub(crate) fn rule_options(&self) -> &ConfigLintRuleOptions {
        &self.rule_options
    }
}

impl LinterConfig {
    /// Returns true when the config matches the built-in defaults.
    pub fn is_default(&self) -> bool {
        self == &Self::default()
    }

    /// Whether the host wants the strict-reactivity rule enabled. The rule
    /// shows up when `type/no-reactivity-loss` is explicitly configured to
    /// `warn` or `error` (rather than `off`). CLI users opt in via
    /// `--strict-reactivity`; LSP users opt in via the same rule entry.
    pub fn strict_reactivity_enabled(&self) -> bool {
        self.rules
            .get("type/no-reactivity-loss")
            .map(|severity| !matches!(severity, LintRuleSeverity::Off))
            .unwrap_or(false)
    }

    /// Whether native type-aware lint should run.
    ///
    /// The config-only `typeAware` switch enables preset-provided type-aware
    /// rules. An explicitly enabled `type/*` rule also counts as an opt-in.
    pub fn type_aware_lint_enabled(&self) -> bool {
        self.rules.contains_key(TYPE_AWARE_LINT_MARKER)
            || self.rules.iter().any(|(rule, severity)| {
                is_public_rule(rule)
                    && rule.starts_with("type/")
                    && !matches!(severity, LintRuleSeverity::Off)
            })
    }

    fn enable_type_aware_lint(&mut self) {
        self.rules
            .insert(TYPE_AWARE_LINT_MARKER.into(), LintRuleSeverity::Warn);
    }

    /// Whether source comments must not suppress diagnostics.
    pub fn no_inline_config(&self) -> bool {
        self.rules
            .get(NO_INLINE_CONFIG_MARKER)
            .is_some_and(|severity| !matches!(severity, LintRuleSeverity::Off))
    }

    /// Whether to report accepted suppressions that match no final diagnostic.
    pub fn report_unused_disable_directives(&self) -> bool {
        self.rules
            .get(REPORT_UNUSED_DISABLE_MARKER)
            .is_some_and(|severity| !matches!(severity, LintRuleSeverity::Off))
    }

    /// Rule names explicitly disabled by config.
    pub fn disabled_rules(&self) -> Vec<String> {
        let mut rules = self
            .rules
            .iter()
            .filter(|(rule, severity)| {
                is_public_rule(rule) && matches!(severity, LintRuleSeverity::Off)
            })
            .map(|(rule, _)| rule.clone())
            .collect::<Vec<_>>();
        rules.sort();
        rules
    }

    /// Rule-level severities explicitly configured as `warn` or `error`.
    pub fn rule_severity_overrides(&self) -> Vec<(String, LintRuleSeverity)> {
        let mut rules = self
            .rules
            .iter()
            .filter(|(rule, severity)| {
                is_public_rule(rule) && !matches!(severity, LintRuleSeverity::Off)
            })
            .map(|(rule, severity)| (rule.clone(), *severity))
            .collect::<Vec<_>>();
        rules.sort_by(|(left, _), (right, _)| left.cmp(right));
        rules
    }

    /// Rule names explicitly enabled by config.
    pub fn enabled_rules(&self) -> Vec<String> {
        let mut rules = self
            .rules
            .iter()
            .filter(|(rule, severity)| {
                is_public_rule(rule) && !matches!(severity, LintRuleSeverity::Off)
            })
            .map(|(rule, _)| rule.clone())
            .collect::<Vec<_>>();
        rules.sort();
        rules
    }

    /// Rule categories explicitly disabled by config.
    pub fn disabled_categories(&self) -> Vec<String> {
        let mut categories = self
            .rules
            .iter()
            .filter_map(|(rule, severity)| {
                let category = category_marker_name(rule)?;
                matches!(severity, LintRuleSeverity::Off).then(|| String::from(category))
            })
            .collect::<Vec<_>>();
        categories.sort();
        categories
    }

    /// Category-level severities explicitly configured as `warn` or `error`.
    pub fn category_severity_overrides(&self) -> Vec<(String, LintRuleSeverity)> {
        let mut categories = self
            .rules
            .iter()
            .filter_map(|(rule, severity)| {
                let category = category_marker_name(rule)?;
                (!matches!(severity, LintRuleSeverity::Off))
                    .then(|| (String::from(category), *severity))
            })
            .collect::<Vec<_>>();
        categories.sort_by(|(left, _), (right, _)| left.cmp(right));
        categories
    }
}

impl Default for LinterConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            preset: None,
            rules: FxHashMap::default(),
        }
    }
}

impl From<RawLinterConfig> for LinterConfig {
    fn from(raw: RawLinterConfig) -> Self {
        let mut config = raw.config;
        if raw.strict_reactivity {
            config
                .rules
                .entry("type/no-reactivity-loss".into())
                .or_insert(LintRuleSeverity::Warn);
        }
        if let Some(ignore) = raw.no_inline_config {
            config.rules.insert(
                NO_INLINE_CONFIG_MARKER.into(),
                if ignore {
                    LintRuleSeverity::Warn
                } else {
                    LintRuleSeverity::Off
                },
            );
        }
        if let Some(report) = raw.report_unused_disable_directives {
            config.rules.insert(
                REPORT_UNUSED_DISABLE_MARKER.into(),
                if report {
                    LintRuleSeverity::Warn
                } else {
                    LintRuleSeverity::Off
                },
            );
        }
        if raw.type_aware {
            config.enable_type_aware_lint();
        }
        for (category, severity) in raw.categories {
            config.rules.insert(
                crate::cstr!("{CATEGORY_LINT_MARKER_PREFIX}{category}"),
                severity,
            );
        }
        config
    }
}

fn is_public_rule(rule: &str) -> bool {
    rule != TYPE_AWARE_LINT_MARKER
        && rule != NO_INLINE_CONFIG_MARKER
        && rule != REPORT_UNUSED_DISABLE_MARKER
        && category_marker_name(rule).is_none()
}

fn category_marker_name(rule: &str) -> Option<&str> {
    rule.strip_prefix(CATEGORY_LINT_MARKER_PREFIX)
}

#[cfg(test)]
mod tests {
    use super::{LintRuleSeverity, LinterConfig, RawLinterConfig};

    #[test]
    fn unused_disable_setting_defaults_and_explicit_values_are_internal_policy() {
        for (json, enabled) in [
            ("{}", false),
            (r#"{"reportUnusedDisableDirectives":false}"#, false),
            (r#"{"reportUnusedDisableDirectives":true}"#, true),
        ] {
            let raw = serde_json::from_str::<RawLinterConfig>(json).unwrap();
            let config = LinterConfig::from(raw);
            assert_eq!(config.report_unused_disable_directives(), enabled);
            assert!(config.enabled_rules().is_empty());
            assert!(config.disabled_rules().is_empty());
            assert!(config.rule_severity_overrides().is_empty());
            assert!(!config.type_aware_lint_enabled());
        }
        assert!(
            serde_json::from_str::<RawLinterConfig>(r#"{"reportUnusedDisableDirectives":"true"}"#)
                .is_err()
        );
    }

    #[test]
    fn no_inline_config_defaults_and_explicit_values_are_internal_policy() {
        for (json, enabled) in [
            ("{}", false),
            (r#"{"noInlineConfig":false}"#, false),
            (r#"{"noInlineConfig":true}"#, true),
        ] {
            let raw = serde_json::from_str::<RawLinterConfig>(json).unwrap();
            let config = LinterConfig::from(raw);
            assert_eq!(config.no_inline_config(), enabled);
            assert!(config.enabled_rules().is_empty());
            assert!(config.disabled_rules().is_empty());
            assert!(config.rule_severity_overrides().is_empty());
        }
        assert!(serde_json::from_str::<RawLinterConfig>(r#"{"noInlineConfig":"true"}"#).is_err());
    }

    #[test]
    fn type_aware_lint_defaults_to_disabled() {
        assert!(!LinterConfig::default().type_aware_lint_enabled());
    }

    #[test]
    fn type_aware_lint_can_be_enabled_as_a_group() {
        let mut config = LinterConfig::default();
        config.enable_type_aware_lint();

        assert!(config.type_aware_lint_enabled());
        assert!(config.enabled_rules().is_empty());
    }

    #[test]
    fn raw_type_aware_deserializes_as_group_opt_in() {
        let raw = serde_json::from_str::<RawLinterConfig>(r#"{ "typeAware": true }"#).unwrap();
        let config = LinterConfig::from(raw);

        assert!(config.type_aware_lint_enabled());
        assert!(config.enabled_rules().is_empty());
    }

    #[test]
    fn enabled_type_rule_counts_as_type_aware_opt_in() {
        let mut config = LinterConfig::default();
        config.rules.insert(
            "type/no-unsafe-template-binding".into(),
            LintRuleSeverity::Warn,
        );

        assert!(config.type_aware_lint_enabled());
    }

    #[test]
    fn disabled_type_rule_does_not_opt_in() {
        let mut config = LinterConfig::default();
        config
            .rules
            .insert("type/no-reactivity-loss".into(), LintRuleSeverity::Off);

        assert!(!config.type_aware_lint_enabled());
    }

    #[test]
    fn rule_severity_overrides_include_warn_and_error_rules() {
        let mut config = LinterConfig::default();
        config
            .rules
            .insert("html/id-duplication".into(), LintRuleSeverity::Warn);
        config
            .rules
            .insert("vue/permitted-contents".into(), LintRuleSeverity::Error);
        config
            .rules
            .insert("vue/require-scoped-style".into(), LintRuleSeverity::Off);

        assert_eq!(
            config.rule_severity_overrides(),
            [
                ("html/id-duplication".into(), LintRuleSeverity::Warn),
                ("vue/permitted-contents".into(), LintRuleSeverity::Error),
            ]
        );
        assert_eq!(config.disabled_rules(), ["vue/require-scoped-style"]);
    }

    #[test]
    fn category_overrides_split_disabled_from_severity_overrides() {
        let raw = serde_json::from_str::<RawLinterConfig>(
            r#"{ "categories": { "style": "off", "a11y": "warn" } }"#,
        )
        .unwrap();
        let config = LinterConfig::from(raw);

        assert_eq!(config.disabled_categories(), ["style"]);
        assert_eq!(
            config.category_severity_overrides(),
            [("a11y".into(), LintRuleSeverity::Warn)]
        );
    }

    #[test]
    fn rule_options_deserialize_through_raw_linter_config() {
        let raw = serde_json::from_str::<RawLinterConfig>(
            r#"{ "ruleOptions": {
                "script/no-restricted-globals": { "globals": [
                    { "name": "process", "message": "Use a typed helper." },
                    { "name": "alert" }
                ] },
                "script/no-restricted-members": { "members": [
                    { "object": "window", "property": "localStorage" }
                ] }
            } }"#,
        )
        .unwrap();
        let options = raw.rule_options();

        assert_eq!(
            options.restricted_globals(),
            [
                ("process".into(), Some("Use a typed helper.".into())),
                ("alert".into(), None),
            ]
        );
        assert_eq!(
            options.restricted_members(),
            [("window".into(), "localStorage".into(), None)]
        );
    }

    #[test]
    fn rule_options_default_to_empty() {
        let raw = serde_json::from_str::<RawLinterConfig>("{}").unwrap();
        let options = raw.rule_options();
        assert!(options.is_empty());
        assert!(options.restricted_globals().is_empty());
        assert!(options.restricted_members().is_empty());
    }
}
