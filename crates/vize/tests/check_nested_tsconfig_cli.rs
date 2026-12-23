//! `vize check --tsconfig` with a configuration below the project root and a
//! syntax error in another file, which moves the check into a session.
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]

use crate::support::corsa_requirement;
use serde_json::json;
use std::process::Command;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../tests/_fixtures/differential/typechecker/nested-batch-config/",
            $name
        ))
    };
}

/// TypeScript prints this when its input closes before it has handled `exit`.
/// The two race, so the line may or may not appear.
const TEARDOWN: &str = "error handling method 'exit': EOF\n";

#[test]
fn a_syntax_error_keeps_the_type_errors_of_a_nested_tsconfig() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(
        std::env::var_os("CORSA_PATH").map(|path| path.to_string_lossy().into_owned()),
    ) else {
        return;
    };
    // A configuration at the root must not answer for the chosen one.
    for root_config in [
        None,
        Some(r#"{"compilerOptions":{"strict":false},"include":["src/**/*"]}"#),
    ] {
        let root = tempfile::tempdir().unwrap();
        let mut files = vec![
            ("package.json", r#"{"private":true,"type":"module"}"#),
            (
                "playground/tsconfig.json",
                fixture!("playground.tsconfig.json.txt"),
            ),
            ("src/App.vue", fixture!("App.vue.txt")),
            ("src/bad.ts", fixture!("bad.ts.txt")),
            ("src/value.ts", fixture!("value.ts.txt")),
        ];
        files.extend(root_config.map(|config| ("tsconfig.json", config)));
        for (path, content) in files {
            let path = root.path().join(path);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, content).unwrap();
        }
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(root.path())
            .env("CORSA_PATH", &corsa_path)
            .env_remove("VIZE_SILENCE_CORSA_FALLBACK")
            .args(["check", "--quiet", "--format", "json"])
            .args(["--tsconfig", "playground/tsconfig.json"])
            .output()
            .unwrap();
        // The session is the planned route here, so Vize announces nothing.
        let stderr = String::from_utf8(output.stderr).unwrap();
        assert!(stderr.is_empty() || stderr == TEARDOWN, "{stderr:?}");
        assert_eq!(output.status.code(), Some(1));
        let report: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        assert_eq!(
            report["files"],
            json!([
                {
                    "file": "src/App.vue",
                    "diagnostics": ["error:3:7 [TS2322] Type 'number | undefined' is not assignable to type 'number'.\n  Type 'undefined' is not assignable to type 'number'."]
                },
                {
                    "file": "src/bad.ts",
                    "diagnostics": ["error:1:7 [TS1134] Variable declaration expected."]
                },
                { "file": "src/value.ts", "diagnostics": [] }
            ]),
            "{report:#}"
        );
    }
}
