//! `vue/next-tick-style` styles against eslint-plugin-vue.
//!
//! Each row lints one authored SFC with one option value. The reported byte
//! ranges must equal the ranges eslint-plugin-vue reports for the same source
//! and option: the default, `"promise"` and `"callback"`, over a JavaScript
//! and a TypeScript component.
use serde_json::{Value, json};
use vize_linter::{LintPreset, Linter};
use vize_shared_lib::config::ConfigLintRuleOptions;

const RULE: &str = "vue/next-tick-style";
const CORPUS: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/next-tick-style-resolution/cases.json"
);
const REFERENCE: &str = include_str!(
    "../../../tests/_fixtures/differential/linter/next-tick-style-resolution/eslint-plugin-vue.original.json"
);
const SOURCES: [(&str, &str); 2] = [
    (
        "Styles.vue.txt",
        include_str!(
            "../../../tests/_fixtures/differential/linter/next-tick-style-resolution/Styles.vue.txt"
        ),
    ),
    (
        "Typed.vue.txt",
        include_str!(
            "../../../tests/_fixtures/differential/linter/next-tick-style-resolution/Typed.vue.txt"
        ),
    ),
];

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
fn next_tick_styles_report_the_pinned_upstream_ranges() {
    let corpus: Value = serde_json::from_str(CORPUS).unwrap();
    let reference: Value = serde_json::from_str(REFERENCE).unwrap();
    assert_eq!(reference["provider"]["eslint-plugin-vue"], "10.12.0");
    let cases = corpus["cases"].as_array().unwrap();
    let rows = reference["rows"].as_array().unwrap();
    assert_eq!(cases.len(), rows.len());
    assert_eq!(cases.len(), 6);

    for (case, row) in cases.iter().zip(rows) {
        let id = case["id"].as_str().unwrap();
        assert_eq!(row["id"], id);
        let (_, source) = SOURCES
            .iter()
            .find(|(file, _)| case["file"] == *file)
            .unwrap();
        assert_eq!(case["rule"], RULE);
        let options: ConfigLintRuleOptions = if case["options"].is_null() {
            ConfigLintRuleOptions::default()
        } else {
            serde_json::from_value(json!({ RULE: case["options"] })).unwrap()
        };
        let result = Linter::with_preset(LintPreset::Incremental)
            .with_enabled_rules(Some(vec![RULE.into()]))
            .with_config_rule_options(&options)
            .lint_sfc(source, "Probe.vue");
        let mut actual = result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.rule_name == RULE)
            .map(|diagnostic| (u64::from(diagnostic.start), u64::from(diagnostic.end)))
            .collect::<Vec<_>>();
        actual.sort_unstable();
        assert_eq!(actual, ranges(&row["findings"]), "{id}");
        assert_eq!(actual.len(), result.diagnostics.len(), "{id}");
    }

    let counts = rows
        .iter()
        .map(|row| row["findings"].as_array().unwrap().len())
        .collect::<Vec<_>>();
    assert_eq!(counts, [18, 18, 20, 4, 4, 2]);

    // The upstream callback style has no fix, and Vize offers none either.
    for row in [&rows[2], &rows[5]] {
        for finding in row["findings"].as_array().unwrap() {
            assert_eq!(finding["messageId"], "useCallback");
            assert_eq!(finding["fix"], Value::Null);
        }
    }
}
