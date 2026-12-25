#![cfg(test)]
//! TypeScript's options decide how `vize check` checks a JavaScript SFC, as
//! they do for a `.js` file, and its JSDoc types count in every mode.

use std::path::Path;
use std::process::Command;

use serde_json::Value;
use vize_shared_lib::{String, cstr};

use crate::support::vue_javascript_modes::{MODES, expected, link_vue, write};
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
            let message = message.split(" (source: ").next().unwrap();
            let path = file["file"].as_str().unwrap();
            rows.push(cstr!("{path}:{position} {code}: {message}"));
        }
    }
    rows.sort();
    rows
}

/// An empty project beside the workspace's other test projects, and a checker.
fn project(name: &str) -> Option<(tempfile::TempDir, std::string::String)> {
    let workspace = Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .unwrap();
    let corsa = corsa_requirement::required_or_skip(corsa_path::resolve(workspace))?;
    let cases = workspace.join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    let project = tempfile::Builder::new()
        .prefix(name)
        .tempdir_in(cases)
        .unwrap();
    link_vue(project.path(), workspace);
    Some((project, corsa))
}

#[test]
fn every_mode_reports_what_vue_tsc_reports() {
    let Some((project, corsa)) = project("check-vue-javascript-modes-") else {
        return;
    };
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

/// TypeScript does not load JavaScript from `node_modules`, so a component of a
/// linked workspace package must be read from its own place.
#[test]
fn a_workspace_package_component_keeps_its_jsdoc_types() {
    let Some((project, corsa)) = project("check-vue-javascript-package-") else {
        return;
    };
    let root = project.path();
    for directory in ["src", "packages/ui/src", "node_modules/@w"] {
        std::fs::create_dir_all(root.join(directory)).unwrap();
    }
    for (name, text) in [
        (
            "packages/ui/package.json",
            r#"{ "name": "@w/ui", "version": "1.0.0", "type": "module", "exports": { "./*": "./src/*" } }"#,
        ),
        (
            "packages/ui/src/Field.vue",
            "<script>\nimport { defineComponent } from 'vue'\n/** @type {number} */\nexport const limit = 1\n/** @param {string} name */\nexport const greet = (name) => name\nexport default defineComponent({ props: { size: { type: Number, required: true } } })\n</script>\n<template><p>{{ size }}</p></template>\n",
        ),
        (
            "src/main.ts",
            "import Field, { greet, limit } from '@w/ui/Field.vue'\nexport const text: string = limit\nexport const upper: number = greet('a')\nexport const size: string = new Field({ size: 1 }).size\n",
        ),
        (
            "tsconfig.json",
            r#"{ "compilerOptions": { "allowJs": true, "strict": true, "target": "ES2022", "module": "ESNext",
"moduleResolution": "bundler", "types": [], "noEmit": true }, "include": ["src/**/*"] }"#,
        ),
    ] {
        std::fs::write(root.join(name), text).unwrap();
    }
    let (package, link) = (root.join("packages/ui"), root.join("node_modules/@w/ui"));
    #[cfg(unix)]
    std::os::unix::fs::symlink(package, link).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(package, link).unwrap();

    assert_eq!(
        checked(root, &corsa),
        [
            "src/main.ts:2:14 TS2322: Type 'number' is not assignable to type 'string'.",
            "src/main.ts:3:14 TS2322: Type 'string' is not assignable to type 'number'.",
            "src/main.ts:4:14 TS2322: Type 'number' is not assignable to type 'string'.",
        ]
    );
}
