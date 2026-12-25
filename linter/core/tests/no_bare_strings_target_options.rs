//! `vue/no-bare-strings-in-template` target options against eslint-plugin-vue.
//!
//! Each row lints the same authored SFC with one option object. The reported
//! byte ranges must equal the ranges eslint-plugin-vue reports for the same
//! source and options, covering the default targets, replaced attribute maps,
//! component-name lookups and replaced directive lists.
use serde_json::{Value, json};
use vize_linter::{LintPreset, Linter};
use vize_shared_lib::config::ConfigLintRuleOptions;

const RULE: &str = "vue/no-bare-strings-in-template";
const CORPUS: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/no-bare-strings-target-options-14662/cases.json"
);
const REFERENCE: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/no-bare-strings-target-options-14662/eslint-plugin-vue.original.json"
);
const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/no-bare-strings-target-options-14662/Targets.vue.txt"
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

#[test]
fn bare_string_target_options_report_the_pinned_upstream_ranges() {
    let corpus: Value = serde_json::from_str(CORPUS).unwrap();
    let reference: Value = serde_json::from_str(REFERENCE).unwrap();
    assert_eq!(reference["provider"]["eslint-plugin-vue"], "10.12.0");
    let cases = corpus["cases"].as_array().unwrap();
    let rows = reference["rows"].as_array().unwrap();
    assert_eq!(cases.len(), rows.len());
    assert_eq!(cases.len(), 8);

    for (case, row) in cases.iter().zip(rows) {
        let id = case["id"].as_str().unwrap();
        assert_eq!(row["id"], id);
        assert_eq!(case["file"], "Targets.vue.txt");
        assert_eq!(case["rule"], RULE);
        let options: ConfigLintRuleOptions = if case["options"].is_null() {
            ConfigLintRuleOptions::default()
        } else {
            serde_json::from_value(json!({ RULE: case["options"] })).unwrap()
        };
        let result = Linter::with_preset(LintPreset::Incremental)
            .with_enabled_rules(Some(vec![RULE.into()]))
            .with_config_rule_options(&options)
            .lint_sfc(SOURCE, "Probe.vue");
        let mut actual = result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == RULE)
            .map(|diagnostic| (u64::from(diagnostic.start), u64::from(diagnostic.end)))
            .collect::<Vec<_>>();
        actual.sort_unstable();
        assert_eq!(actual, ranges(&row["findings"]), "{id}");
        assert!(
            result
                .diagnostics
                .iter()
                .all(|diagnostic| diagnostic.fix.is_none()),
            "{id}: the rule is not fixable upstream"
        );
    }
}
