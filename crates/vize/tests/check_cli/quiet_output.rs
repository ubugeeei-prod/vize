//! Quiet text keeps its complete summary; JSON still carries every diagnostic.

use super::{Command, create_cli_project, resolve_test_corsa_path, vite_config};
use serde_json::{Value, json};
use std::{fs, path::Path, process::Output};

const INVALID: &str = "export const value: string = 1;\nexport const other: number = \"x\";\n";
const VALID: &str = "export const value: string = \"ok\";\nexport const other: number = 1;\n";

fn run(root: &Path, runtime: &str, label: &str, args: &[&str]) -> Output {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .env("CORSA_PATH", runtime)
        .env("NO_COLOR", "1")
        .env_remove("FORCE_COLOR")
        .args(["check", ".", "--servers", "1"])
        .args(args)
        .output()
        .unwrap();
    if let Some(capture) = std::env::var_os("VIZE_QUIET_REPORT_CAPTURE_DIR") {
        let directory = Path::new(&capture).join(label);
        fs::create_dir_all(&directory).unwrap();
        fs::write(directory.join("stdout"), &output.stdout).unwrap();
        fs::write(directory.join("stderr"), &output.stderr).unwrap();
        fs::write(
            directory.join("status.json"),
            serde_json::to_vec(
                &json!({"code":output.status.code(),"success":output.status.success()}),
            )
            .unwrap(),
        )
        .unwrap();
    }
    output
}

fn duration(value: &str) {
    let number = ["ns", "µs", "ms", "s"]
        .into_iter()
        .find_map(|unit| value.strip_suffix(unit))
        .unwrap_or_else(|| panic!("unexpected duration {value:?}"));
    assert!(
        number
            .bytes()
            .all(|byte| byte.is_ascii_digit() || byte == b'.')
    );
    let number = number.parse::<f64>().unwrap();
    assert!(number.is_finite() && number >= 0.0);
}

/// Normalize only the five (or six declaration) Duration fields we actually print.
fn summary(output: &Output, declarations: bool) -> String {
    let stdout = std::str::from_utf8(&output.stdout).unwrap();
    let (header, rest) = stdout.strip_prefix('\n').unwrap().split_once('\n').unwrap();
    let (prefix, timing) = header.split_once(" files in ").unwrap();
    let (total, parts) = timing.split_once(" (collect: ").unwrap();
    duration(total);
    let labels = if declarations {
        [", imports: ", ", gen: ", ", corsa: ", ", dts: "].as_slice()
    } else {
        [", imports: ", ", gen: ", ", corsa: "].as_slice()
    };
    let mut remainder = parts.strip_suffix(')').unwrap();
    for label in labels {
        let (value, tail) = remainder.split_once(label).unwrap();
        duration(value);
        remainder = tail;
    }
    duration(remainder);
    format!("{prefix} files in <durations>\n{rest}")
}

fn expected(diagnostics: Value) -> Value {
    json!({
        "files":[{"file":"src/entry.ts","diagnostics":diagnostics}],
        "programs":[{"root":".","tsconfig":"tsconfig.json","compilerOptions":{
            "strict":true,"target":"ES2022","module":"ESNext",
            "moduleResolution":"bundler","noEmit":true
        },"files":["src/entry.ts"]}],
        "errorCount":diagnostics.as_array().unwrap().len(),"warningCount":0,"fileCount":1
    })
}

fn progress(root: &Path) -> String {
    format!(
        "Building Corsa virtual project for 1 files under {}...\nRunning Corsa diagnostics for 1 files...\n",
        root.display()
    )
}

fn expected_pattern_warning() -> Value {
    json!({
        "files":[{"file":"src/App.vue","diagnostics":[
            "warning:2:55 [TS2322] Type 'boolean' is not assignable to type '{ \"Unreachable v-when\": never; }'. (source: <template v-match=\"state\"><p v-when=\"'a'\"/><p v-when=\"'a'\"/><p v-when=\"'b'\"/></template>)"
        ]}],
        "programs":[{"root":".","tsconfig":"tsconfig.json","compilerOptions":{
            "strict":true,"target":"ES2022","module":"ESNext",
            "moduleResolution":"bundler","noEmit":true
        },"files":["src/App.vue"]}],
        "errorCount":0,"warningCount":1,"fileCount":1
    })
}

#[test]
fn quiet_text_preserves_errors_repair_and_profile_while_quiet_json_keeps_full_messages() {
    let Some(runtime) = resolve_test_corsa_path() else {
        return;
    };
    let root = create_cli_project("quiet-report-errors", &[("src/entry.ts", INVALID)]);
    for (label, args) in [
        ("invalid-quiet", vec!["--quiet", "--no-config"]),
        (
            "invalid-quiet-verbose",
            vec!["--quiet", "--verbose", "--no-config"],
        ),
        (
            "invalid-quiet-profile",
            vec!["--quiet", "--no-config", "--profile-json", "profile.json"],
        ),
    ] {
        let output = run(&root, &runtime, label, &args);
        assert_eq!(output.status.code(), Some(1));
        assert_eq!(output.stderr, b"");
        assert_eq!(
            summary(&output, false),
            "✗ Type checked 1 files in <durations>\n  2 error(s)\n"
        );
    }
    let profile: Value =
        serde_json::from_slice(&fs::read(root.join("profile.json")).unwrap()).unwrap();
    assert_eq!(profile["schema_version"], 1);
    assert!(!profile["spans"].as_array().unwrap().is_empty());

    let errors = json!([
        "error:1:14 [TS2322] Type 'number' is not assignable to type 'string'.",
        "error:2:14 [TS2322] Type 'string' is not assignable to type 'number'."
    ]);
    for (label, args) in [
        ("invalid-json", vec!["--format", "json", "--no-config"]),
        (
            "invalid-quiet-json",
            vec!["--quiet", "--format", "json", "--no-config"],
        ),
    ] {
        let output = run(&root, &runtime, label, &args);
        assert_eq!(output.status.code(), Some(1));
        let stderr = if label == "invalid-json" {
            progress(&root)
        } else {
            String::new()
        };
        assert_eq!(std::str::from_utf8(&output.stderr).unwrap(), stderr);
        assert_eq!(
            serde_json::from_slice::<Value>(&output.stdout).unwrap(),
            expected(errors.clone())
        );
    }

    fs::write(root.join("src/entry.ts"), VALID).unwrap();
    let clean = run(
        &root,
        &runtime,
        "repaired-quiet",
        &["--quiet", "--no-config"],
    );
    assert_eq!(clean.status.code(), Some(0));
    assert_eq!(clean.stderr, b"");
    assert_eq!(
        summary(&clean, false),
        "✓ Type checked 1 files in <durations>\n  No type errors found!\n"
    );
    let json = run(
        &root,
        &runtime,
        "repaired-quiet-json",
        &["--quiet", "--format", "json", "--no-config"],
    );
    assert_eq!(json.status.code(), Some(0));
    assert_eq!(json.stderr, b"");
    assert_eq!(
        serde_json::from_slice::<Value>(&json.stdout).unwrap(),
        expected(json!([]))
    );
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn quiet_text_preserves_real_pattern_warning_counts_and_max_warning_failure() {
    let Some(runtime) = resolve_test_corsa_path() else {
        return;
    };
    let source = "<script setup lang=\"ts\">const state = 'a' as 'a' | 'b';</script>\n<template v-match=\"state\"><p v-when=\"'a'\"/><p v-when=\"'a'\"/><p v-when=\"'b'\"/></template>";
    let root = create_cli_project("quiet-report-warning", &[("src/App.vue", source)]);
    vite_config::write(&root, r#"{"experimentals":{"patternedTemplate":true}}"#);
    let plain = run(&root, &runtime, "warning-json", &["--format", "json"]);
    assert_eq!(plain.status.code(), Some(0));
    assert_eq!(std::str::from_utf8(&plain.stderr).unwrap(), progress(&root));
    let packet: Value = serde_json::from_slice(&plain.stdout).unwrap();
    assert_eq!(packet, expected_pattern_warning());
    let quiet_json = run(
        &root,
        &runtime,
        "warning-quiet-json",
        &["--quiet", "--format", "json"],
    );
    assert_eq!(quiet_json.status.code(), Some(0));
    assert_eq!(quiet_json.stderr, b"");
    assert_eq!(
        quiet_json.stdout, plain.stdout,
        "quiet JSON retains the entire warning packet"
    );
    for (limit, status, stderr) in [("1", 0, ""), ("0", 1, "\nToo many warnings (1 > max 0)\n")] {
        let output = run(
            &root,
            &runtime,
            &format!("warning-limit-{limit}"),
            &["--quiet", "--max-warnings", limit],
        );
        assert_eq!(output.status.code(), Some(status));
        assert_eq!(std::str::from_utf8(&output.stderr).unwrap(), stderr);
        assert_eq!(
            summary(&output, false),
            "✓ Type checked 1 files in <durations>\n  No type errors found!\n  1 warning(s)\n"
        );
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn quiet_text_preserves_complete_declaration_file_and_destination() {
    let Some(runtime) = resolve_test_corsa_path() else {
        return;
    };
    let root = create_cli_project("quiet-report-declaration", &[("src/entry.ts", VALID)]);
    let output = run(
        &root,
        &runtime,
        "declaration-quiet",
        &[
            "--quiet",
            "--no-config",
            "--declaration",
            "--declaration-dir",
            "types",
        ],
    );
    assert_eq!(output.status.code(), Some(0));
    assert_eq!(output.stderr, b"");
    let destination = root.join("types");
    assert_eq!(
        summary(&output, true),
        format!(
            "✓ Type checked 1 files in <durations>\n  No type errors found!\n  Emitted 1 declaration file(s) to {}\n",
            destination.display()
        )
    );
    assert_eq!(
        fs::read_to_string(destination.join("entry.d.ts")).unwrap(),
        "export declare const value: string;\nexport declare const other: number;\n"
    );
    fs::remove_dir_all(root).unwrap();
}
