//! Shared project harness for the classic-`<script>` / `<script setup>` scope
//! tests.
//!
//! Every expectation those tests assert was recorded from a real
//! `vue-tsc` 3.3.4 + `vue` 3.6.0-beta.10 run over byte-identical fixtures, so
//! the formatted rows produced here are directly comparable to `vue-tsc`'s
//! `file(line,column): error TSxxxx: message` output.
// Clippy's relative tests/ input heuristic can suppress these lints, so these
// existing fixture permissions cannot require a diagnostic.
#![allow(clippy::expect_used, reason = "tests assert by panicking")]
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]

use std::path::Path;

use vize_typechecker::{BatchTypeChecker, BatchTypeCheckerTrait};

const TSCONFIG: &str = r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["src/**/*"]
}"#;

/// Type-check `files` as one project and return every diagnostic formatted as
/// `path(line,column): error TSxxxx: message`, sorted, with authored 1-based
/// positions — the exact shape `vue-tsc` prints.
pub fn check(files: &[(&str, &str)]) -> Vec<String> {
    let project = tempfile::tempdir().expect("temporary project should be created");
    let root = project.path();
    write_file(root, "tsconfig.json", TSCONFIG);
    // These are Vue parity tests: use the pinned dependency's real overloads,
    // including defineModel, instead of an incomplete handwritten Vue module.
    let vue = std::fs::canonicalize(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/node_modules/vue"),
    )
    .expect("install the workspace dependencies before running Vue parity tests");
    std::fs::create_dir(root.join("node_modules")).expect("node_modules should be created");
    #[cfg(unix)]
    std::os::unix::fs::symlink(vue, root.join("node_modules/vue"))
        .expect("the pinned Vue dependency should be linked");
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(vue, root.join("node_modules/vue"))
        .expect("the pinned Vue dependency should be linked");
    for (path, source) in files {
        write_file(root, path, source);
    }

    let mut checker = BatchTypeChecker::new(root).expect("type checker should start");
    checker.scan_project().expect("project should scan");
    let result = checker.check_project().expect("project should type check");
    // The checker reports canonical paths; `tempdir()` may hand back a symlink.
    let root = &std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());

    let mut rows: Vec<String> = result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            let path = diagnostic
                .file
                .strip_prefix(root)
                .unwrap_or(&diagnostic.file)
                .to_string_lossy()
                .replace('\\', "/");
            let severity = match diagnostic.severity {
                1 => "error",
                2 => "warning",
                3 => "info",
                _ => "hint",
            };
            let code = diagnostic
                .code
                .map(|code| format!("TS{code}"))
                .unwrap_or_else(|| String::from("TS0"));
            format!(
                "{path}({},{}): {severity} {code}: {}",
                diagnostic.line + 1,
                diagnostic.column + 1,
                diagnostic.message
            )
        })
        .collect();
    rows.sort();
    rows
}

fn write_file(root: &Path, path: &str, source: &str) {
    let path = root.join(path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).expect("parent directory should be created");
    }
    std::fs::write(path, source).expect("fixture should be written");
}
