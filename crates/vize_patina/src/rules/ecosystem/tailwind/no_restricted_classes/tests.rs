use super::TailwindNoRestrictedClasses;
use crate::diagnostic::Severity;
use crate::linter::Linter;
use crate::rule::RuleRegistry;
use vize_l0::config::ConfigLintRuleOptions;

const OPTIONS: &str = r#"{ "ecosystem/tailwind-no-restricted-classes": {
    "restrict": [{ "pattern": "^text-red-500$", "message": "Use a semantic color." }]
} }"#;

fn lint(source: &str, config: &str) -> crate::linter::LintResult {
    let options: ConfigLintRuleOptions = serde_json::from_str(config).unwrap();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(TailwindNoRestrictedClasses::default()));
    Linter::with_registry(registry)
        .with_config_rule_options(&options)
        .lint_template(source, "test.vue")
}

#[test]
fn static_and_conditional_occurrences_keep_complete_messages_ranges_and_no_fixes() {
    let source =
        "<div class=\"text-red-500\" /><div :class=\"active ? 'text-red-500' : 'text-current'\" />";
    let result = lint(source, OPTIONS);
    let actual: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| {
            (
                d.rule_name,
                d.severity,
                d.message.as_str(),
                d.start,
                d.end,
                d.fix.is_none(),
                d.help.is_none(),
            )
        })
        .collect();
    assert_eq!(
        actual,
        vec![
            (
                "ecosystem/tailwind-no-restricted-classes",
                Severity::Warning,
                "Restricted Tailwind CSS class `text-red-500`. Use a semantic color.",
                12,
                24,
                true,
                true
            ),
            (
                "ecosystem/tailwind-no-restricted-classes",
                Severity::Warning,
                "Restricted Tailwind CSS class `text-red-500`. Use a semantic color.",
                51,
                63,
                true,
                true
            ),
        ]
    );
}

#[test]
fn exact_names_do_not_match_substrings_and_first_matching_policy_reports_once() {
    let result = lint(
        r#"<div class="p-2 px-2 p-20" />"#,
        r#"{
      "ecosystem/tailwind-no-restricted-classes": { "restrict": ["p-2", { "pattern": "^p-2$", "message": "second" }] }
    }"#,
    );
    let actual: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| (d.message.as_str(), d.start, d.end, d.fix.is_none()))
        .collect();
    assert_eq!(
        actual,
        vec![("Restricted Tailwind CSS class `p-2`", 12, 15, true)]
    );
}

#[test]
fn incomplete_interpolations_escaped_spellings_unrelated_values_and_allowed_classes_stay_clean() {
    for source in [
        r#"<div class="text-current" />"#,
        r#"<div :class="`text-red-${shade}`" />"#,
        r#"<div :class="`text-red-500${suffix}`" />"#,
        r#"<div :class="'text-red-\x3500'" />"#,
        r#"<div title="text-red-500" :title="'text-red-500'" />"#,
        r#"<div :class="other('text-red-500')" />"#,
    ] {
        let actual: Vec<_> = lint(source, OPTIONS)
            .diagnostics
            .into_iter()
            .map(|d| (d.rule_name, d.message, d.start, d.end))
            .collect();
        assert_eq!(actual, vec![], "{source}");
    }
}

#[test]
fn an_invalid_pattern_is_reported_once_without_an_automatic_edit() {
    let result = lint(
        r#"<div class="p-2" /><p class="p-4" />"#,
        r#"{
      "ecosystem/tailwind-no-restricted-classes": { "restrict": [{ "pattern": "[" }] }
    }"#,
    );
    let actual: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| (d.message.as_str(), d.start, d.end, d.fix.is_none()))
        .collect();
    assert_eq!(
        actual,
        vec![("Invalid restricted class pattern `[`", 0, 0, true)]
    );
}

#[test]
fn omitted_restrictions_report_nothing() {
    let result = lint(r#"<div class="text-red-500" />"#, "{}");
    let actual: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| (d.rule_name, d.message.as_str(), d.start, d.end))
        .collect();
    assert_eq!(actual, vec![]);
}

#[test]
fn helper_names_follow_project_settings() {
    let source = r#"<div :class="cn('p-2') + classes('p-2')" />"#;
    let result = lint(
        source,
        r#"{
      "tailwind": { "callees": ["classes"] },
      "ecosystem/tailwind-no-restricted-classes": { "restrict": ["p-2"] }
    }"#,
    );
    let actual: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| (d.message.as_str(), d.start, d.end, d.fix.is_none()))
        .collect();
    assert_eq!(
        actual,
        vec![("Restricted Tailwind CSS class `p-2`", 34, 37, true)]
    );
}

#[test]
fn object_spreads_retain_static_keys_and_refuse_array_and_string_values() {
    let source = r#"<div :class="{ ...{ 'p-2': active }, ...extra, 'p-2': true }" /><div :class="cn({ ...(on && { 'p-2': true }) })" />"#;
    let options = r#"{ "ecosystem/tailwind-no-restricted-classes": { "restrict": ["p-2"] } }"#;
    let result = lint(source, options);
    let actual: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| (d.message.as_str(), d.start, d.end, d.fix.is_none()))
        .collect();
    assert_eq!(
        actual,
        vec![
            ("Restricted Tailwind CSS class `p-2`", 21, 24, true),
            ("Restricted Tailwind CSS class `p-2`", 48, 51, true),
            ("Restricted Tailwind CSS class `p-2`", 95, 98, true),
        ]
    );
    for source in [
        r#"<div :class="{ ...['p-2'], ...'p-2' }" />"#,
        r#"<div :class="{ ...{ 'p-\x32': active } }" />"#,
        r#"<div :class="{ ...{ [name]: active }, ...extra }" />"#,
    ] {
        let actual: Vec<_> = lint(source, options)
            .diagnostics
            .into_iter()
            .map(|d| (d.message, d.start, d.end))
            .collect();
        assert_eq!(actual, vec![], "{source}");
    }
}
