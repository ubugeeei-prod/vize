//! Engine wiring for the built-in `css/*` lint rules.
//!
//! The `css/*` rules implement [`StyleRule`](crate::rules::css::StyleRule),
//! over the L1 structure of every style language, or
//! [`CssRule`](crate::rules::css::CssRule), over a lightningcss parse of
//! plain CSS, and are assembled by [`CssLinter`](crate::rules::css::CssLinter).
//! This module drives that linter from the SFC `<style>` pipeline and merges
//! the reported diagnostics into the file-level [`LintResult`].
//!
//! Like the built-in script rules, `css/*` rules are **opt-in**: they only run
//! when the active preset or the host configuration enables them by name.

use super::{LintResult, Linter};
use crate::rules::css::no_display_none::NoDisplayNoneForTemplate;
use crate::rules::css::{
    CssLinter, CssRule, CssRuleMeta, NoDisplayNone, NoHardcodedValues, NoIdSelectors, NoImportant,
    NoUtilityClasses, NoVBindPerformance, PreferLogicalProperties, PreferNestedSelectors,
    PreferSlotted, RequireFontDisplay, StyleRule,
};
use vize_compiler_sfc::SfcDescriptor;
use vize_shared_lib::profile;

pub(crate) const RULE_NO_IMPORTANT: &str = "css/no-important";
pub(crate) const RULE_NO_ID_SELECTORS: &str = "css/no-id-selectors";
pub(crate) const RULE_PREFER_LOGICAL_PROPERTIES: &str = "css/prefer-logical-properties";
pub(crate) const RULE_REQUIRE_FONT_DISPLAY: &str = "css/require-font-display";
pub(crate) const RULE_PREFER_NESTED_SELECTORS: &str = "css/prefer-nested-selectors";
pub(crate) const RULE_NO_DISPLAY_NONE: &str = "css/no-display-none";
pub(crate) const RULE_NO_V_BIND_PERFORMANCE: &str = "css/no-v-bind-performance";
pub(crate) const RULE_NO_HARDCODED_VALUES: &str = "css/no-hardcoded-values";
pub(crate) const RULE_NO_UTILITY_CLASSES: &str = "css/no-utility-classes";
pub(crate) const RULE_PREFER_SLOTTED: &str = "css/prefer-slotted";

/// The full ordered set of built-in `css/*` rule names.
///
/// Order matches [`CssLinter::with_all_rules`] so that, when every rule is
/// enabled, diagnostics keep the same ordering as the standalone linter.
const ALL_BUILTIN_CSS_RULE_NAMES: &[&str] = &[
    RULE_NO_IMPORTANT,
    RULE_NO_ID_SELECTORS,
    RULE_PREFER_LOGICAL_PROPERTIES,
    RULE_REQUIRE_FONT_DISPLAY,
    RULE_PREFER_NESTED_SELECTORS,
    RULE_NO_DISPLAY_NONE,
    RULE_NO_V_BIND_PERFORMANCE,
    RULE_NO_HARDCODED_VALUES,
    RULE_NO_UTILITY_CLASSES,
    RULE_PREFER_SLOTTED,
];

#[inline]
pub(crate) const fn all_builtin_css_rule_names() -> &'static [&'static str] {
    ALL_BUILTIN_CSS_RULE_NAMES
}

const OPINIONATED_AND_NUXT_CSS_PRESETS: &[&str] = &["opinionated", "nuxt"];

/// Metadata the Oxlint plugin uses to register a built-in `css/*` rule.
pub struct BuiltinCssRuleMeta {
    /// Stable rule identifier, including the `css/` namespace.
    pub name: &'static str,
    /// User-facing summary of the condition the rule enforces.
    pub description: &'static str,
    /// Severity used when a preset enables the rule without an override.
    pub default_severity: crate::Severity,
    /// Named presets that enable the rule.
    pub presets: &'static [&'static str],
}

/// Return metadata for all built-in `css/*` rules in canonical registry order.
///
/// These rules are not `RuleRegistry` entries, so hosts that only walk the
/// registry (the Oxlint metadata collector) never see them unless this list
/// is exported beside the script and Musea catalogs.
pub fn builtin_css_rules() -> Vec<BuiltinCssRuleMeta> {
    ALL_BUILTIN_CSS_RULE_NAMES
        .iter()
        .filter_map(|rule_name| {
            let meta = css_rule_for_name(rule_name)?.meta();
            Some(BuiltinCssRuleMeta {
                name: meta.name,
                description: meta.description,
                default_severity: meta.default_severity,
                presets: OPINIONATED_AND_NUXT_CSS_PRESETS,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::builtin_css_rules;
    use crate::Linter;

    #[test]
    fn structure_rules_read_every_style_language() {
        let linter = Linter::new().with_enabled_rules(Some(vec!["css/no-important".into()]));
        // css/no-id-selectors reads the same structure.
        let source = "<template><div class=\"a\" /></template>\n<style>.a { margin: 0 !important; }</style>\n<style lang=\"postcss\">.b { margin: 0 !important; }</style>\n<style lang=\"scss\">.c { margin: 0 !important; }</style>\n<style lang=\"less\">.d { margin: 0 !important; }</style>\n<style lang=\"stylus\">.e { margin: 0 !important; }</style>\n<style lang=\"sass\">.f\n  margin: 0 !important</style>\n";
        let lines: Vec<usize> = linter
            .lint_sfc(source, "Card.vue")
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == "css/no-important")
            .map(|diagnostic| {
                source
                    .get(..diagnostic.start as usize)
                    .unwrap_or_default()
                    .matches('\n')
                    .count()
                    + 1
            })
            .collect();
        // css, postcss, scss, less, stylus, then the sass declaration line.
        assert_eq!(lines, [2, 3, 4, 5, 6, 8]);
    }

    #[test]
    fn builtin_css_rules_cover_the_opinionated_and_nuxt_presets() {
        let rules = builtin_css_rules();
        assert_eq!(rules.len(), 10);
        assert!(rules.iter().any(|rule| rule.name == "css/no-important"));
        assert!(rules.iter().all(|rule| {
            rule.presets == ["opinionated", "nuxt"]
                && !rule.description.is_empty()
                && rule.default_severity == crate::Severity::Warning
        }));
    }
}

/// Whether any built-in `css/*` rule is both configured for this linter
/// (`css_rules`) and enabled (`is_rule_enabled`).
#[inline]
pub(crate) fn has_active_builtin_css_rules(linter: &Linter) -> bool {
    linter
        .css_rules
        .iter()
        .copied()
        .any(|rule_name| linter.is_rule_enabled(rule_name))
}

/// Construct the boxed [`CssRule`] for a built-in `css/*` rule name.
/// A built-in rule and the lane that reads it.
enum BuiltinCssRule {
    /// Reads plain CSS through lightningcss.
    Css(Box<dyn CssRule>),
    /// Reads the L1 structure of every style language.
    Style(Box<dyn StyleRule>),
}

impl BuiltinCssRule {
    fn meta(&self) -> &'static CssRuleMeta {
        match self {
            Self::Css(rule) => rule.meta(),
            Self::Style(rule) => rule.meta(),
        }
    }
}

fn css_rule_for_name(rule_name: &str) -> Option<BuiltinCssRule> {
    let style: Option<Box<dyn StyleRule>> = match rule_name {
        RULE_NO_IMPORTANT => Some(Box::new(NoImportant)),
        RULE_NO_ID_SELECTORS => Some(Box::new(NoIdSelectors)),
        RULE_PREFER_LOGICAL_PROPERTIES => Some(Box::new(PreferLogicalProperties)),
        RULE_REQUIRE_FONT_DISPLAY => Some(Box::new(RequireFontDisplay)),
        RULE_PREFER_SLOTTED => Some(Box::new(PreferSlotted)),
        _ => None,
    };
    if let Some(rule) = style {
        return Some(BuiltinCssRule::Style(rule));
    }
    let rule: Box<dyn CssRule> = match rule_name {
        RULE_PREFER_NESTED_SELECTORS => Box::new(PreferNestedSelectors),
        RULE_NO_DISPLAY_NONE => Box::new(NoDisplayNone),
        RULE_NO_V_BIND_PERFORMANCE => Box::new(NoVBindPerformance),
        RULE_NO_HARDCODED_VALUES => Box::new(NoHardcodedValues::default()),
        RULE_NO_UTILITY_CLASSES => Box::new(NoUtilityClasses),
        _ => return None,
    };
    Some(BuiltinCssRule::Css(rule))
}

/// Run every active built-in `css/*` rule against each plain-CSS `<style>`
/// block of the SFC and append the diagnostics to `result`.
pub(crate) fn append_builtin_css_diagnostics(
    linter: &Linter,
    descriptor: &SfcDescriptor<'_>,
    result: &mut LintResult,
    template_surface: Option<&vize_ir_l1::markup::SurfaceTree<'_>>,
) {
    if descriptor.styles.is_empty() {
        return;
    }

    // Build a `CssLinter` carrying only the active rules, preserving the order
    // declared in `ALL_BUILTIN_CSS_RULE_NAMES`.
    let mut css_linter = CssLinter::new();
    for rule_name in ALL_BUILTIN_CSS_RULE_NAMES {
        if linter.css_rules.contains(rule_name)
            && linter.is_rule_enabled(rule_name)
            && let Some(rule) = css_rule_for_name(rule_name)
        {
            let rule = match rule {
                BuiltinCssRule::Style(rule) => {
                    css_linter.add_style_rule(rule);
                    continue;
                }
                BuiltinCssRule::Css(rule) => rule,
            };
            let rule = if *rule_name == RULE_NO_DISPLAY_NONE
                && descriptor
                    .styles
                    .iter()
                    .any(|style| style.content.contains(":global("))
                && let Some(surface) = template_surface
            {
                Box::new(NoDisplayNoneForTemplate::new(surface)) as Box<dyn CssRule>
            } else {
                rule
            };
            css_linter.add_rule(rule);
        }
    }

    for style in &descriptor.styles {
        // External styles (`<style src="...">`) have no inline content to lint.
        // A `lang` with no style dialect stays opaque.
        let Some(language) = vize_ir_l1::container::lang::style_lang(style.lang.as_deref()).ok()
        else {
            continue;
        };
        if style.src.is_some() || !css_linter.reads(language) {
            continue;
        }
        let source = style.content.as_ref();
        if source.trim().is_empty() {
            continue;
        }
        let css_result = profile!(
            "patina.css_rule.lint_style_block",
            css_linter.lint_block(source, style.loc.start, language, true)
        );
        super::severity::append_with_rule_overrides(
            result,
            css_result.diagnostics,
            &linter.severity_overrides,
        );
    }
}
