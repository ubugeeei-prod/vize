#![cfg(test)]
//! TypeScript's options decide how `vize check` checks a JavaScript SFC, as
//! they do for a `.js` file, and its JSDoc types count in every mode.

use std::path::Path;
use std::process::Command;

use serde_json::Value;
use vize_l0::{String, cstr};

use crate::support::vue_javascript_modes::{MODES, expected, write};
use crate::support::{corsa_path, corsa_requirement};

/// One `path:line:column TScode: message` row per diagnostic.
fn checked(root: &Path, corsa: &str) -> Vec<String> {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .env("CORSA_PATH", corsa)
        .args(["check", "--tsconfig", "tsconfig.json", "--format", "json"])
        .output()
        .unwrap();
    let report: Value = serde_json::from_slice(&output.stdout)
        .unwrap_or_else(|error| panic!("{error}: {output:?}"));
    let mut rows = Vec::new();
    for file in report["files"].as_array().unwrap() {
        for diagnostic in file["diagnostics"].as_array().unwrap() {
            let text = diagnostic.as_str().unwrap().lines().next().unwrap();
            let (position, rest) = text
                .strip_prefix("error:")
                .and_then(|text| text.split_once(" ["))
                .unwrap_or_else(|| panic!("{text}"));
            let (code, message) = rest.split_once("] ").unwrap();
            let path = file["file"].as_str().unwrap();
            rows.push(cstr!("{path}:{position} {code}: {message}"));
        }
    }
    rows.sort();
    rows
}

#[test]
fn every_mode_reports_what_vue_tsc_reports() {
    let workspace = Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .unwrap();
    let Some(corsa) = corsa_requirement::required_or_skip(corsa_path::resolve(workspace)) else {
        return;
    };
    let cases = workspace.join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    let project = tempfile::Builder::new()
        .prefix("check-vue-javascript-modes-")
        .tempdir_in(cases)
        .unwrap();
    let packages = project.path().join("node_modules");
    std::fs::create_dir_all(&packages).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(workspace.join("node_modules/vue"), packages.join("vue")).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(workspace.join("node_modules/vue"), packages.join("vue"))
        .unwrap();

    for mode in MODES {
        write(project.path(), mode, "");
        assert_eq!(
            checked(project.path(), &corsa),
            expected(mode),
            "{}",
            mode.name
        );
    }
}
