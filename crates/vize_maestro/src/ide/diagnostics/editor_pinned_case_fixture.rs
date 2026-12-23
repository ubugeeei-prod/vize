//! Opens one pinned differential editor case with real Vue and TypeScript.
#![expect(
    clippy::expect_used,
    clippy::indexing_slicing,
    reason = "tests assert by panicking"
)]

use super::editor_typecheck_fixture::{resolve_test_tsgo_binary, write_corsa_config};
use crate::server::ServerState;
use serde_json::Value;
use std::path::{Path, PathBuf};
use tower_lsp::lsp_types::Url;

fn workspace() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

pub(super) fn read(case: &str, file: &str) -> String {
    let path = workspace()
        .join("tests/_fixtures/differential/lsp")
        .join(case)
        .join(file);
    std::fs::read_to_string(path).expect("fixture")
}

/// The case's entry, opened with `options`; `None` without tsgo or `vue`.
pub(super) fn open_case(
    name: &str,
    options: &Value,
) -> Option<(tempfile::TempDir, ServerState, Url)> {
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
    let case: Value = serde_json::from_str(&read(name, "case.json")).expect("case");
    let entry = case["entry"].as_str().expect("entry");
    let mut entry_source = None;
    for file in case["files"].as_array().expect("files") {
        let source = read(name, file["source"].as_str().expect("source"));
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
        case["languageId"].as_str().unwrap_or("vue").into(),
    );
    Some((dir, state, uri))
}
