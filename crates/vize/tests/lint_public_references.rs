//! User-facing references must resolve outside the Vize source checkout.
use std::{fs, process::Command};

#[test]
fn cli_rule_references_are_absolute_in_terminal_and_machine_formats() {
    let root = tempfile::tempdir().unwrap();
    fs::write(
        root.path().join("App.vue"),
        include_str!("../../../tests/_fixtures/differential/linter/public-rule-reference-14660/Reference.vue.txt"),
    )
    .unwrap();
    for format in ["plain", "stylish", "text", "json"] {
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(root.path())
            .args(["lint", "--preset", "all", "-f", format, "App.vue"])
            .output()
            .unwrap();
        let text = format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(!output.status.success(), "{format}: {text}");
        assert!(text.contains("https://github.com/ubugeeei-prod/vize/blob/main/docs/content/rules/reference/vue-no-v-html.md"), "{format}: {text}");
        assert!(!text.contains("Reference: docs/"), "{format}: {text}");
    }
}
