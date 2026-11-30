//! What one editor session leaves in the temporary directory.

use crate::support::{
    corsa_path, corsa_requirement,
    lsp_process::{LspProcess, file_uri},
};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const APP: &str =
    include_str!("../../../../tests/_fixtures/differential/lsp/exit-temp-storage/App.vue.txt");
const FILES: [(&str, &str); 3] = [
    ("src/App.vue", APP),
    (
        "tsconfig.json",
        include_str!(
            "../../../../tests/_fixtures/differential/lsp/exit-temp-storage/tsconfig.json.txt"
        ),
    ),
    (
        "vite.config.mjs",
        include_str!(
            "../../../../tests/_fixtures/differential/lsp/exit-temp-storage/vite.config.mjs.txt"
        ),
    ),
];

/// Every path below `root`, relative to it and with `/` separators.
fn inventory(root: &Path) -> Vec<std::string::String> {
    fn visit(root: &Path, current: &Path, paths: &mut Vec<std::string::String>) {
        for entry in fs::read_dir(current).unwrap().map(Result::unwrap) {
            let path = entry.path();
            let relative = path.strip_prefix(root).unwrap().to_string_lossy();
            paths.push(relative.replace('\\', "/"));
            if entry.file_type().unwrap().is_dir() {
                visit(root, &path, paths);
            }
        }
    }
    let mut paths = Vec::new();
    visit(root, root, &mut paths);
    paths.sort();
    paths
}

/// Runs one session in a private temporary directory and returns its diagnostics
/// with everything it left behind.
fn session(corsa: Option<&str>, requests_shutdown: bool) -> (Value, Vec<std::string::String>) {
    let directory = tempfile::tempdir().unwrap();
    let project = directory.path().join("project");
    let temporary = directory.path().join("temporary");
    fs::create_dir_all(project.join("src")).unwrap();
    fs::create_dir(&temporary).unwrap();
    for (name, contents) in FILES {
        fs::write(project.join(name), contents).unwrap();
    }
    let app = project.join("src/App.vue");
    let mut command = Command::new(env!("CARGO_BIN_EXE_vize"));
    command.current_dir(&project).arg("lsp");
    for name in ["TMPDIR", "TMP", "TEMP"] {
        command.env(name, &temporary);
    }
    if let Some(corsa) = corsa {
        command.env("CORSA_PATH", corsa);
    }
    let mut lsp = LspProcess::spawn_command(command, Stdio::piped());
    let uri = file_uri(&app);
    lsp.send(json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"processId":null,"rootUri":file_uri(&project),"capabilities":{},"initializationOptions":{"editor":true,"lint":false,"typecheck":corsa.is_some()}}}));
    assert_eq!(lsp.recv_response(1).get("error"), None);
    lsp.send(json!({"jsonrpc":"2.0","method":"initialized","params":{}}));
    lsp.send(json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":uri,"languageId":"vue","version":1,"text":APP}}}));
    let publication = lsp.recv_matching(|message| {
        message["method"] == "textDocument/publishDiagnostics"
            && message["params"]["uri"].as_str() == Some(uri.as_str())
            && message["params"]["version"] == 1
    });
    if requests_shutdown {
        lsp.send(json!({"jsonrpc":"2.0","id":2,"method":"shutdown"}));
        assert_eq!(
            lsp.recv_response(2),
            json!({"jsonrpc":"2.0","id":2,"result":null})
        );
    }
    lsp.send(json!({"jsonrpc":"2.0","method":"exit"}));
    lsp.wait_for_exit();
    (
        publication["params"]["diagnostics"].clone(),
        inventory(&temporary),
    )
}

#[test]
fn a_session_without_a_checker_leaves_no_storage() {
    for requests_shutdown in [true, false] {
        let (diagnostics, left) = session(None, requests_shutdown);
        assert_eq!(diagnostics, json!([]));
        // The user's root is made with the first project; it stays for the next one.
        assert_eq!(left, ["vize-canon"]);
    }
}

#[test]
fn a_typechecked_session_leaves_only_the_empty_session_sweep_lock() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let Some(corsa) = corsa_requirement::required_or_skip(corsa_path::resolve(&root)) else {
        return;
    };
    let corsa = PathBuf::from(corsa).canonicalize().unwrap();
    let (diagnostics, left) = session(corsa.to_str(), true);
    let case: Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/lsp/exit-temp-storage/case.json"
    ))
    .unwrap();
    assert_eq!(diagnostics, case["initialDiagnostics"]);
    assert_eq!(
        left,
        [
            "vize-canon",
            "vize-canon/editor",
            "vize-canon/editor/sessions",
            "vize-canon/editor/sessions/.gc.lock",
        ]
    );
}

/// A session's own removal can still be running on a worker thread when the
/// process exits. Each exit waits for it, so repeated sessions never leave a
/// directory cut short.
#[test]
fn repeated_typechecked_sessions_never_leave_a_removal_cut_short() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let Some(corsa) = corsa_requirement::required_or_skip(corsa_path::resolve(&root)) else {
        return;
    };
    let corsa = PathBuf::from(corsa).canonicalize().unwrap();
    // The same project as the exit-temp-storage case, pinned for this contract.
    for (pinned, file) in [
        (
            include_str!(
                "../../../../tests/_fixtures/differential/lsp/exit-editor-session-removal/App.vue.txt"
            ),
            "src/App.vue",
        ),
        (
            include_str!(
                "../../../../tests/_fixtures/differential/lsp/exit-editor-session-removal/tsconfig.json.txt"
            ),
            "tsconfig.json",
        ),
        (
            include_str!(
                "../../../../tests/_fixtures/differential/lsp/exit-editor-session-removal/vite.config.mjs.txt"
            ),
            "vite.config.mjs",
        ),
    ] {
        assert_eq!(
            FILES.iter().find(|(name, _)| *name == file).unwrap().1,
            pinned
        );
    }
    let case: Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/lsp/exit-editor-session-removal/case.json"
    ))
    .unwrap();
    for _ in 0..8 {
        let (diagnostics, left) = session(corsa.to_str(), true);
        assert_eq!(diagnostics, case["initialDiagnostics"]);
        assert_eq!(
            left,
            [
                "vize-canon",
                "vize-canon/editor",
                "vize-canon/editor/sessions",
                "vize-canon/editor/sessions/.gc.lock",
            ]
        );
    }
}
