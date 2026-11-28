//! A template value the compiler rejects reaches the editor once: as the
//! linter's `parser/template` or `vue/valid-v-for` diagnostic, never again
//! from the type checker.
#![expect(
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::disallowed_methods,
    reason = "tests assert by panicking; tower-lsp diagnostic codes are std strings"
)]

use super::DiagnosticService;
use super::editor_typecheck_fixture::{resolve_test_tsgo_binary, write_corsa_config};
use crate::server::ServerState;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use tower_lsp::lsp_types::{NumberOrString, Url};

const CASE: &str = "template-value-syntax-once";

fn workspace() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

fn read(file: &str) -> String {
    let path = workspace()
        .join("tests/_fixtures/differential/lsp")
        .join(CASE)
        .join(file);
    std::fs::read_to_string(path).expect("fixture")
}

/// The pinned case, opened with `options`; `None` without tsgo or `vue`.
fn open_case(options: &Value) -> Option<(tempfile::TempDir, ServerState, Url)> {
    let corsa = resolve_test_tsgo_binary()?;
    let vue = [
        workspace().join("playground/node_modules/vue"),
        workspace().join("node_modules/vue"),
    ]
    .into_iter()
    .find_map(|path| path.canonicalize().ok())?;
    let dir = tempfile::tempdir().expect("temp project");
    let root = dir.path().canonicalize().expect("physical root");
    let modules = root.join("node_modules");
    std::fs::create_dir(&modules).expect("node_modules");
    for (name, path) in [
        ("vue", vue.clone()),
        ("@vue", vue.parent().expect("vue scope").join("@vue")),
    ] {
        #[cfg(unix)]
        std::os::unix::fs::symlink(path, modules.join(name)).expect("link");
        #[cfg(windows)]
        std::os::windows::fs::symlink_dir(path, modules.join(name)).expect("link");
    }
    write_corsa_config(&root, &corsa);
    let case: Value = serde_json::from_str(&read("case.json")).expect("case");
    let entry = case["entry"].as_str().expect("entry");
    let mut entry_source = None;
    for file in case["files"].as_array().expect("files") {
        let source = read(file["source"].as_str().expect("source"));
        let path = root.join(file["runtimePath"].as_str().expect("path"));
        std::fs::create_dir_all(path.parent().expect("parent")).expect("dir");
        std::fs::write(&path, &source).expect("write");
        if file["runtimePath"] == entry {
            entry_source = Some(source);
        }
    }
    let state = ServerState::new();
    state.apply_lsp_initialization_options(Some(options));
    state.set_workspace_root(root.clone());
    state.load_workspace_config(&root);
    let uri = Url::from_file_path(root.join(entry)).expect("uri");
    state.documents.open(
        uri.clone(),
        entry_source.expect("entry input"),
        1,
        "vue".into(),
    );
    Some((dir, state, uri))
}

/// The type checker adds nothing for the rejected values: the pinned packet
/// is the script's own TS2322.
#[test]
fn the_type_checker_adds_no_template_value_diagnostic() {
    let case: Value = serde_json::from_str(&read("case.json")).expect("case");
    let mut options = case["initializationOptions"].clone();
    options["ecosystem"] = json!(false);
    let Some((_dir, state, uri)) = open_case(&options) else {
        return;
    };
    let diagnostics = crate::runtime::block_on(DiagnosticService::collect_async(&state, &uri));
    assert_eq!(
        serde_json::to_value(diagnostics).expect("json"),
        case["initialDiagnostics"]
    );
}

/// With the linter on, each rejected value has exactly its lint diagnostic.
#[test]
fn an_unfinished_template_value_is_reported_once() {
    let Some((_dir, state, uri)) = open_case(&json!({
        "lint": true,
        "ecosystem": false,
        "typecheck": true
    })) else {
        return;
    };
    let diagnostics = crate::runtime::block_on(DiagnosticService::collect_async(&state, &uri));
    let reported = diagnostics
        .iter()
        .map(|diagnostic| {
            (
                diagnostic.source.as_deref(),
                diagnostic.code.clone(),
                // Lint messages carry their help text after the first line.
                diagnostic.message.lines().next().unwrap_or_default(),
                (
                    diagnostic.range.start.line,
                    diagnostic.range.start.character,
                    diagnostic.range.end.line,
                    diagnostic.range.end.character,
                ),
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        reported,
        [
            (
                Some("vize/lint"),
                Some(NumberOrString::String("parser/template".to_string())),
                "Error parsing JavaScript expression.",
                (5, 8, 5, 15),
            ),
            (
                Some("vize/lint"),
                Some(NumberOrString::String("vue/valid-v-for".to_string())),
                "v-for has invalid syntax: expected 'item in items' or '(item, index) in items'",
                (7, 5, 7, 20),
            ),
            (
                Some("vize/types"),
                Some(NumberOrString::Number(2322)),
                "Type 'string' is not assignable to type 'number'.",
                (2, 6, 2, 11),
            ),
        ],
        "{diagnostics:#?}"
    );
}
