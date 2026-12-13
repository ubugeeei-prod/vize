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

#[test]
fn standalone_helpers_preserve_restrictions_ranges_and_module_directives() {
    let options: ConfigLintRuleOptions = serde_json::from_str(OPTIONS).unwrap();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(TailwindNoRestrictedClasses::configured(
        Some(vec!["tw".into()]),
        options.tailwind_restricted_classes().unwrap(),
    )));
    let linter = Linter::with_registry(registry).with_report_unused_disable_directives(true);
    let source = r#"// 雪
cn('text-red-500')
tw('text-current', `text-red-${shade}`, 'text-red-\x3500')
// eslint-disable-next-line ecosystem/tailwind-no-restricted-classes
tw('text-red-500')
export const badge = tw('p-2 text-red-500', { ...{ 'text-red-500': active } })"#;
    for file in ["badge.ts", "badge.js", "badge.tsx"] {
        let result = linter.lint_script(source, file);
        let expected: Vec<_> = source
            .match_indices("text-red-500")
            .skip(2)
            .map(|(start, token)| (start, start + token.len()))
            .collect();
        assert_eq!(
            result.diagnostics.len(),
            2,
            "{file}: {:?}",
            result.diagnostics
        );
        for (d, (start, end)) in result.diagnostics.iter().zip(expected) {
            assert_eq!((d.start as usize, d.end as usize), (start, end));
            assert_eq!(
                d.message.as_str(),
                "Restricted Tailwind CSS class `text-red-500`. Use a semantic color."
            );
            assert!(d.fix.is_none());
        }
    }
}

#[test]
fn standalone_exact_name_checks_the_configured_rule_without_a_css_entry() {
    let options = serde_json::from_str(
        r#"{
        "ecosystem/tailwind-no-restricted-classes": { "restrict": ["text-red-500"] }
    }"#,
    )
    .unwrap();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(TailwindNoRestrictedClasses::default()));
    let linter = Linter::with_registry(registry).with_config_rule_options(&options);
    let result = linter.lint_script("export const badge = cn('text-red-500')", "badge.ts");
    assert_eq!(result.diagnostics.len(), 1);
    assert_eq!(
        result.diagnostics[0].message.as_str(),
        "Restricted Tailwind CSS class `text-red-500`"
    );
    let source = r#"cn("text-red-500 " + extra, extra + " text-red-500", "text-red-500" + suffix, prefix + "text-red-500", prefix + "text-red-500" + suffix)"#;
    let result = linter.lint_script(source, "badge.ts");
    assert_eq!(result.diagnostics.len(), 2);
    for (diagnostic, (start, token)) in result
        .diagnostics
        .iter()
        .zip(source.match_indices("text-red-500"))
    {
        assert_eq!(
            (diagnostic.start as usize, diagnostic.end as usize),
            (start, start + token.len())
        );
    }
}
