use super::TailwindNoRestrictedClasses;
use vize_linter::Linter;
use vize_linter::RuleRegistry;
use vize_linter_rule::diagnostic::Severity;
use vize_shared_lib::config::ConfigLintRuleOptions;

const OPTIONS: &str = r#"{ "ecosystem/tailwind-no-restricted-classes": {
    "restrict": [{ "pattern": "^text-red-500$", "message": "Use a semantic color." }]
} }"#;

fn configured(config: &str) -> Linter {
    let options: ConfigLintRuleOptions = serde_json::from_str(config).unwrap();
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(TailwindNoRestrictedClasses::default()));
    Linter::with_registry(registry).with_config_rule_options(&options)
}

fn lint(source: &str, config: &str) -> vize_linter::LintResult {
    configured(config).lint_template(source, "test.vue")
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
fn standalone_helpers_keep_unicode_ranges_complete_messages_and_no_fixes() {
    let source = "const note = 'é';\ncn('text-red-500 text-current');\ncn({ 'text-red-500': active });\nother('text-red-500');\n";
    for extension in ["js", "ts", "mjs", "cjs", "jsx", "tsx"] {
        let result =
            configured(OPTIONS).lint_script(source, &vize_shared_lib::cstr!("policy.{extension}"));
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
                    source.get(d.start as usize..d.end as usize).unwrap(),
                    d.fix.is_none(),
                )
            })
            .collect();
        assert_eq!(
            actual,
            [
                (
                    super::META.name,
                    Severity::Warning,
                    "Restricted Tailwind CSS class `text-red-500`. Use a semantic color.",
                    23,
                    35,
                    "text-red-500",
                    true
                ),
                (
                    super::META.name,
                    Severity::Warning,
                    "Restricted Tailwind CSS class `text-red-500`. Use a semantic color.",
                    58,
                    70,
                    "text-red-500",
                    true
                ),
            ],
            "{extension}"
        );
    }
}

#[test]
fn standalone_helpers_respect_callees_allowed_values_and_dynamic_boundaries() {
    for source in [
        "cn('text-current');",
        "other('text-red-500');",
        "const plain = 'text-red-500';",
        "cn(`text-red-${shade}`);",
        "cn('text-red-\\x3500');",
        "cn({ active: 'text-red-500' });",
    ] {
        let result = configured(OPTIONS).lint_script(source, "policy.ts");
        assert_eq!(result.diagnostics.len(), 0, "{source}");
    }
    let source = "cn('p-2'); classes('p-2');";
    let options = r#"{ "tailwind": { "callees": ["classes"] },
        "ecosystem/tailwind-no-restricted-classes": { "restrict": ["p-2"] } }"#;
    let result = configured(options).lint_script(source, "policy.ts");
    let actual: Vec<_> = result
        .diagnostics
        .iter()
        .map(|d| (d.start, d.end, d.message.as_str()))
        .collect();
    assert_eq!(actual, [(20, 23, "Restricted Tailwind CSS class `p-2`")]);
    assert_eq!(
        configured("{}")
            .lint_script(source, "policy.ts")
            .diagnostics
            .len(),
        0
    );
}

#[test]
fn standalone_module_owner_applies_suppressions_and_no_inline_config_once() {
    let source =
        "// eslint-disable-next-line ecosystem/tailwind-no-restricted-classes\ncn('text-red-500');";
    let linter = configured(OPTIONS)
        .with_report_unused_disable_directives(true)
        .with_rule_severity_overrides(vec![(super::META.name.into(), Severity::Error)]);
    let language = vize_compiler_jsx::JsxLang::Tsx;
    assert_eq!(linter.lint_script(source, "policy.ts").diagnostics.len(), 0);
    assert_eq!(
        linter
            .lint_jsx(source, "policy.tsx", language)
            .diagnostics
            .len(),
        0
    );
    let prepared = linter.prepare_jsx(source, "policy.tsx", language);
    let results = Linter::lint_prepared_batch(vec![(&linter, prepared)]);
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].diagnostics.len(), 0);
    let unfiltered = linter.with_no_inline_config(true);
    for result in [
        unfiltered.lint_script(source, "policy.ts"),
        unfiltered.lint_jsx(source, "policy.tsx", language),
    ] {
        assert_eq!(
            (
                result.error_count,
                result.warning_count,
                result.diagnostics.len()
            ),
            (1, 0, 1)
        );
        assert_eq!(
            result.diagnostics.first().map(|d| d.fix.is_none()),
            Some(true)
        );
    }
    let disabled = unfiltered.with_disabled_rules(vec![super::META.name.into()]);
    assert_eq!(
        disabled.lint_script(source, "policy.ts").diagnostics.len(),
        0
    );
}

#[test]
fn standalone_invalid_policy_is_reported_once_per_module_without_a_fix() {
    let config =
        r#"{ "ecosystem/tailwind-no-restricted-classes": { "restrict": [{ "pattern": "[" }] } }"#;
    for source in ["cn('p-2'); cn('p-4');", "const value = 'p-2';"] {
        let result = configured(config).lint_script(source, "policy.ts");
        let actual: Vec<_> = result
            .diagnostics
            .iter()
            .map(|d| (d.message.as_str(), d.start, d.end, d.fix.is_none()))
            .collect();
        assert_eq!(
            actual,
            [("Invalid restricted class pattern `[`", 0, 0, true)]
        );
    }
}
