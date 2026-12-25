//! `additionalDirectives` of `vue/no-child-content` and
//! `vue/require-toggle-inside-transition` against eslint-plugin-vue.
//!
//! Each row lints one authored SFC with one option object. Findings must start
//! where eslint-plugin-vue starts them. Ends differ by design: the transition
//! rule reports the whole element, upstream only its start tag.
use serde_json::{Value, json};
use vize_linter::{LintPreset, Linter};
use vize_shared_lib::config::ConfigLintRuleOptions;

const REFERENCE: &str = include_str!("fixtures/additional-directives/eslint-plugin-vue.json");
const SOURCE: &str = include_str!("fixtures/additional-directives/Directives.vue.txt");

fn starts(rule: &str, enabled: &str, options: &Value) -> Vec<u64> {
    let options: ConfigLintRuleOptions = if options.is_null() {
        ConfigLintRuleOptions::default()
    } else {
        serde_json::from_value(json!({ rule: options })).unwrap()
    };
    let result = Linter::with_preset(LintPreset::Essential)
        .with_enabled_rules(Some(vec![enabled.into()]))
        .with_config_rule_options(&options)
        .lint_sfc(SOURCE, "Directives.vue");
    let mut starts = result
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.rule_name == rule)
        .map(|diagnostic| u64::from(diagnostic.start))
        .collect::<Vec<_>>();
    starts.sort_unstable();
    starts
}

#[test]
fn configured_directives_report_where_the_reference_does() {
    let reference: Value = serde_json::from_str(REFERENCE).unwrap();
    assert_eq!(reference["provider"]["eslint-plugin-vue"], "10.12.0");
    let rows = reference["rows"].as_array().unwrap();
    assert_eq!(rows.len(), 8);
    for row in rows {
        let rule = row["rule"].as_str().unwrap();
        let expected = row["starts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|start| start.as_u64().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(
            starts(rule, rule, &row["options"]),
            expected,
            "{}",
            row["id"]
        );
    }
}

#[test]
fn the_message_names_the_configured_directive() {
    let options: ConfigLintRuleOptions = serde_json::from_value(json!({
        "vue/no-child-content": { "additionalDirectives": ["safe-html"] }
    }))
    .unwrap();
    let result = Linter::with_preset(LintPreset::Essential)
        .with_enabled_rules(Some(vec!["vue/no-child-content".into()]))
        .with_config_rule_options(&options)
        .lint_sfc(
            r#"<template><p v-safe-html="html">child</p></template>"#,
            "Probe.vue",
        );
    let messages: Vec<&str> = result
        .diagnostics
        .iter()
        .map(|diagnostic| diagnostic.message.as_ref())
        .collect();
    assert_eq!(
        messages,
        ["Child content of element with v-safe-html will be overwritten"]
    );
}

#[test]
fn a_configured_bind_directive_counts_as_a_toggle() {
    let findings = |options: Value| {
        let options: ConfigLintRuleOptions =
            serde_json::from_value(json!({ "vue/require-toggle-inside-transition": options }))
                .unwrap();
        Linter::with_preset(LintPreset::Essential)
            .with_enabled_rules(Some(vec!["vue/require-toggle-inside-transition".into()]))
            .with_config_rule_options(&options)
            .lint_sfc(
                r#"<template><Transition><div v-bind="attrs" /></Transition></template>"#,
                "Probe.vue",
            )
            .diagnostics
            .len()
    };
    assert_eq!(findings(json!({})), 1);
    assert_eq!(findings(json!({ "additionalDirectives": ["bind"] })), 0);
}

#[test]
fn options_never_enable_a_rule() {
    let options = json!({ "additionalDirectives": ["dialog", "safe-html"] });
    for rule in [
        "vue/no-child-content",
        "vue/require-toggle-inside-transition",
    ] {
        assert!(
            starts(rule, "vue/html-quotes", &options).is_empty(),
            "{rule}"
        );
    }
}
