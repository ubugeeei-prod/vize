//! Configured `vue/attribute-order` against the pinned eslint-plugin-vue
//! `vue/attributes-order` reference.
//!
//! Each row lints one authored SFC with one option object. The reported byte
//! ranges must equal the ranges eslint-plugin-vue reports for the same source
//! and options.
use serde_json::{Value, json};
use vize_linter::{LintPreset, Linter};
use vize_shared_lib::config::ConfigLintRuleOptions;

const CORPUS: &str =
    include_str!("../../../tests/_fixtures/differential/linter/attribute-order-options/cases.json");
const REFERENCE: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/attribute-order-options/eslint-plugin-vue.original.json"
);
const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/attribute-order-options/Attributes.vue.txt"
);

fn ranges(findings: &Value) -> Vec<(u64, u64)> {
    findings
        .as_array()
        .unwrap()
        .iter()
        .map(|finding| {
            (
                finding["start"].as_u64().unwrap(),
                finding["end"].as_u64().unwrap(),
            )
        })
        .collect()
}

fn lint(options: &ConfigLintRuleOptions) -> Vec<(u64, u64)> {
    let result = Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(vec!["vue/attribute-order".into()]))
        .with_config_rule_options(options)
        .lint_sfc(SOURCE, "Probe.vue");
    let mut actual = result
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.rule_name == "vue/attribute-order")
        .map(|diagnostic| (u64::from(diagnostic.start), u64::from(diagnostic.end)))
        .collect::<Vec<_>>();
    actual.sort_unstable();
    actual
}

#[test]
fn configured_attribute_order_reports_the_pinned_upstream_ranges() {
    let corpus: Value = serde_json::from_str(CORPUS).unwrap();
    let reference: Value = serde_json::from_str(REFERENCE).unwrap();
    assert_eq!(reference["provider"]["eslint-plugin-vue"], "10.12.0");
    let cases = corpus["cases"].as_array().unwrap();
    let rows = reference["rows"].as_array().unwrap();
    assert_eq!(cases.len(), rows.len());
    assert_eq!(cases.len(), 9);

    for (case, row) in cases.iter().zip(rows) {
        let id = case["id"].as_str().unwrap();
        assert_eq!(row["id"], id);
        let options: ConfigLintRuleOptions = if case["options"].is_null() {
            ConfigLintRuleOptions::default()
        } else {
            serde_json::from_value(json!({ "vue/attribute-order": case["options"] })).unwrap()
        };
        assert_eq!(lint(&options), ranges(&row["findings"]), "{id}");
    }
}

#[test]
fn invalid_orders_are_refused_like_upstream() {
    for options in [
        json!({ "order": ["EVENTS", "EVENTS"] }),
        json!({ "order": [["EVENTS", "EVENTS"]] }),
        json!({ "order": ["OTHER_ATTR", "ATTR_STATIC"] }),
        json!({ "order": [["OTHER_ATTR", "ATTR_DYNAMIC"]] }),
        json!({ "order": ["ATTRS"] }),
        json!({ "order": "EVENTS" }),
        json!({ "alphabetical": "yes" }),
        json!({ "sort": true }),
    ] {
        let parsed = serde_json::from_value::<ConfigLintRuleOptions>(
            json!({ "vue/attribute-order": options }),
        );
        assert!(parsed.is_err(), "{options}");
    }
}

#[test]
fn options_never_enable_the_rule() {
    let options: ConfigLintRuleOptions =
        serde_json::from_value(json!({ "vue/attribute-order": { "alphabetical": true } })).unwrap();
    let result = Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(vec!["vue/html-quotes".into()]))
        .with_config_rule_options(&options)
        .lint_sfc(SOURCE, "Probe.vue");
    assert!(
        result
            .diagnostics
            .iter()
            .all(|diagnostic| diagnostic.rule_name != "vue/attribute-order")
    );
}
