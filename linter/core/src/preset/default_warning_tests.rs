//! Whole authored packets for default warning policies and explicit adoption.

use crate::{LintPreset, LintResult, Linter, registry::RuleRegistry};
use serde_json::{Value, json};
use std::collections::BTreeSet;

// This corpus preserves byte-exact packets for an earlier finite set of
// promoted warnings. Later default-preset additions have their own membership
// and rule tests, so keep them out of these historical packet assertions.
const LATER_DEFAULT_RULES: &[&str] = &[
    "script/define-props-destructuring",
    "vue/html-self-closing",
    "vue/no-undefined-refs",
    "vue/no-unused-script-vars",
    "vue/no-unused-setup-bindings",
    "vue/no-this-in-before-route-enter",
    "vue/prefer-const",
];

fn corpus_linter(preset: LintPreset, additionally_disabled: Option<&str>) -> Linter {
    let mut disabled: Vec<_> = LATER_DEFAULT_RULES
        .iter()
        .map(|rule| (*rule).into())
        .collect();
    disabled.extend(additionally_disabled.map(Into::into));
    Linter::with_preset(preset).with_disabled_rules(disabled)
}

fn cases() -> Value {
    serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/lint-preset-default-warnings/cases.json"
    ))
    .unwrap()
}

fn whole(result: &LintResult) -> Value {
    json!({
        "filename": result.filename,
        "error_count": result.error_count, "warning_count": result.warning_count,
        "diagnostics": result.diagnostics.iter().map(|d| json!({
            "rule_name": d.rule_name, "severity": d.severity, "message": d.message,
            "start": d.start, "end": d.end, "help": d.help, "fix": d.fix,
            "labels": d.labels.iter().map(|l| json!({
                "message": l.message, "start": l.start, "end": l.end
            })).collect::<Vec<_>>()
        })).collect::<Vec<_>>()
    })
}

#[test]
fn all_six_presets_emit_the_complete_authored_warning_packets() {
    let corpus = cases();
    for case in corpus["cases"].as_array().unwrap() {
        let filename = case["filename"].as_str().unwrap();
        for preset in LintPreset::ALL {
            let enabled = case["enabledPresets"]
                .as_array()
                .unwrap()
                .iter()
                .any(|name| name == preset.as_str());
            let baseline = if case["baselinePresets"]
                .as_array()
                .unwrap()
                .iter()
                .any(|name| name == preset.as_str())
            {
                case["baselineDiagnostics"].as_array().unwrap().clone()
            } else {
                vec![]
            };
            // SFC diagnostics precede the script warnings appended by lint_sfc.
            let mut diagnostics = baseline.clone();
            if enabled {
                diagnostics.push(case["diagnostic"].clone());
            }
            let expected = json!({
                "filename": filename, "error_count": 0,
                "warning_count": diagnostics.len(), "diagnostics": diagnostics
            });
            let linter = corpus_linter(preset, None);
            assert_eq!(
                whole(&linter.lint_sfc(case["source"].as_str().unwrap(), filename)),
                expected,
                "{} / {}",
                case["id"],
                preset.as_str()
            );
            assert_eq!(
                whole(&linter.lint_sfc(case["repair"].as_str().unwrap(), filename)),
                json!({"filename": filename, "error_count": 0, "warning_count": 0, "diagnostics": []}),
                "{} / {} / repaired",
                case["id"],
                preset.as_str()
            );
            let disabled = corpus_linter(preset, case["rule"].as_str());
            assert_eq!(
                whole(&disabled.lint_sfc(case["source"].as_str().unwrap(), filename)),
                json!({"filename": filename, "error_count": 0, "warning_count": baseline.len(), "diagnostics": baseline}),
                "{} / {} / explicit off",
                case["id"],
                preset.as_str()
            );
            if let Some(negatives) = case["negativeSources"].as_array() {
                let rule = case["rule"].as_str().unwrap();
                let selected =
                    Linter::with_preset(preset).with_enabled_rules(Some(vec![rule.into()]));
                assert_eq!(
                    whole(&selected.lint_sfc(case["source"].as_str().unwrap(), filename)),
                    json!({"filename": filename, "error_count": 0, "warning_count": 1, "diagnostics": [case["diagnostic"]]}),
                    "{} / {} / explicit selection",
                    case["id"],
                    preset.as_str()
                );
                let clean = json!({"filename": filename, "error_count": 0, "warning_count": 0, "diagnostics": []});
                for source in negatives {
                    assert_eq!(
                        whole(&selected.lint_sfc(source.as_str().unwrap(), filename)),
                        clean,
                        "{} / {} / negative {source}",
                        case["id"],
                        preset.as_str()
                    );
                }
                assert_eq!(
                    whole(
                        &selected
                            .with_disabled_rules(vec![rule.into()])
                            .lint_sfc(case["source"].as_str().unwrap(), filename)
                    ),
                    clean,
                    "{} / {} / explicit off overrides selection",
                    case["id"],
                    preset.as_str()
                );
                assert_eq!(
                    whole(
                        &Linter::with_preset(preset)
                            .with_enabled_rules(Some(vec!["vue/valid-v-if".into()]))
                            .lint_sfc(case["source"].as_str().unwrap(), filename)
                    ),
                    clean,
                    "{} / {} / unrelated explicit subset",
                    case["id"],
                    preset.as_str()
                );
            }
        }
        for alias in [
            "default",
            "recommended",
            "general-recommended",
            "happy-path",
        ] {
            assert_eq!(
                whole(
                    &Linter::with_preset(LintPreset::parse(alias).unwrap())
                        .lint_sfc(case["source"].as_str().unwrap(), filename)
                ),
                whole(&Linter::new().lint_sfc(case["source"].as_str().unwrap(), filename)),
                "{} / {alias}",
                case["id"]
            );
        }
    }
}

#[test]
fn preset_registration_and_script_metadata_keep_each_rule_once() {
    for preset in LintPreset::ALL {
        let mut registry = RuleRegistry::with_preset(preset);
        let expected = !matches!(preset, LintPreset::Essential | LintPreset::Incremental);
        assert_eq!(registry.has_rule("vue/no-use-v-else-with-v-for"), expected);
        for _ in 0..2 {
            registry.register_opt_in_rules();
            let names = registry.rule_names();
            assert_eq!(
                names.iter().copied().collect::<BTreeSet<_>>().len(),
                names.len()
            );
            assert_eq!(
                names
                    .iter()
                    .filter(|n| **n == "vue/no-use-v-else-with-v-for")
                    .count(),
                1
            );
        }
        assert_eq!(
            super::builtin_script_rule_names(preset)
                .iter()
                .filter(|n| **n == "script/no-deep-destructure-in-props")
                .count(),
            usize::from(matches!(preset, LintPreset::Opinionated | LintPreset::Nuxt))
        );
    }
    assert_eq!(
        RuleRegistry::with_preset(LintPreset::Incremental)
            .rules()
            .len(),
        0
    );
    assert!(super::builtin_script_rule_names(LintPreset::Incremental).is_empty());
}
