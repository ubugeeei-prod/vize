//! Terminal references work outside the checkout; JSON retains its path contract.
use std::{fs, process::Command};

const PAGE: &str = "docs/content/rules/reference/vue-no-v-html.md";

#[test]
fn terminal_rule_references_are_absolute_and_json_retains_repository_paths() {
    let root = tempfile::tempdir().unwrap();
    fs::write(root.path().join("App.vue"), include_str!("../../../tests/_fixtures/differential/linter/public-rule-reference-14660/Reference.vue.txt")).unwrap();
    fs::write(
        root.path().join("rules.json"),
        r#"{"vue":{"linter":{"preset":"incremental","rules":{"vue/no-v-html":"error"}}}}"#,
    )
    .unwrap();
    for format in ["plain", "stylish", "text", "json"] {
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(root.path())
            .args(["lint", "--config", "rules.json", "-f", format, "App.vue"])
            .env("NO_COLOR", "1")
            .output()
            .unwrap();
        let text = vize_shared_lib::cstr!(
            "{}{}",
            std::str::from_utf8(&output.stdout).unwrap(),
            std::str::from_utf8(&output.stderr).unwrap()
        );
        assert_eq!(output.status.code(), Some(1), "{format}: {text}");
        if format == "json" {
            let report: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
            let pages: Vec<_> = report
                .as_array()
                .unwrap()
                .iter()
                .flat_map(|file| file["messages"].as_array().unwrap())
                .map(|message| message["ruleDocsPath"].as_str().unwrap())
                .collect();
            assert_eq!(pages, [PAGE]);
        } else {
            let references: Vec<_> = text
                .split_whitespace()
                .filter(|token| token.starts_with("https://") || token.starts_with("docs/"))
                .collect();
            assert_eq!(
                references,
                [
                    vize_shared_lib::cstr!(
                        "https://github.com/ubugeeei-prod/vize/blob/main/{PAGE}"
                    )
                    .as_str()
                ],
                "{format}: {text}"
            );
        }
    }
}
