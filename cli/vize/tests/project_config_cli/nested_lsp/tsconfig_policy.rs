//! Whole public CLI/editor reports for the four-file #14635 reproduction.
use super::{LspProcess, Value, file_uri, finish, json, write};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/lsp/nested-tsconfig-policy-14635")
}
fn editor(root: &Path, source: &str) -> Value {
    let mut lsp = LspProcess::spawn(root);
    lsp.send(
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
            "processId":null,"rootUri":file_uri(root),"capabilities":{},
            "initializationOptions":{"editor":true,"lint":true,"typecheck":false}
        }}),
    );
    assert!(lsp.recv_response(1)["error"].is_null());
    lsp.send(json!({"jsonrpc":"2.0","method":"initialized","params":{}}));
    let uri = file_uri(&root.join("packages/app/src/Widget.vue"));
    lsp.send(
        json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{
            "textDocument":{"uri":uri,"languageId":"vue","version":1,"text":source}
        }}),
    );
    let publication = lsp.recv_matching(|message| {
        message["method"] == "textDocument/publishDiagnostics"
            && message["params"]["uri"] == uri.as_str()
            && message["params"]["diagnostics"]
                .as_array()
                .is_some_and(|items| !items.is_empty())
    });
    assert_eq!(publication["params"]["version"], 1);
    let diagnostics = publication["params"]["diagnostics"].clone();
    finish(lsp);
    diagnostics
}

#[test]
fn nested_tsconfig_preserves_complete_cli_and_editor_lint_reports() {
    let mut captures = Vec::new();
    for nested in [true, false] {
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        write(root, "package.json", r#"{"private":true,"type":"module"}"#);
        for name in [
            "tsconfig.json",
            "vite.config.ts",
            "packages/app/tsconfig.json",
            "packages/app/src/Widget.vue",
        ] {
            if name == "packages/app/tsconfig.json" && !nested {
                continue;
            }
            write(
                root,
                name,
                &fs::read_to_string(fixtures().join(vize_shared_lib::cstr!("{name}.txt").as_str()))
                    .unwrap(),
            );
        }
        let source = fs::read_to_string(root.join("packages/app/src/Widget.vue")).unwrap();
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(root)
            .args(["lint", "-f", "json", "packages/app/src/Widget.vue"])
            .output()
            .unwrap();
        let cli: Value = serde_json::from_slice(&output.stdout).unwrap();
        let errors = cli
            .as_array()
            .unwrap()
            .iter()
            .map(|file| file["errorCount"].as_u64().unwrap())
            .sum::<u64>();
        assert_eq!(
            output.status.code(),
            Some(i32::from(errors != 0)),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        let diagnostics = editor(root, &source);
        captures.push(json!({"nestedTsconfig":nested,"cli":cli,"lspDiagnostics":diagnostics}));
    }
    let expected: Value =
        serde_json::from_slice(&fs::read(fixtures().join("reports.expected.json")).unwrap())
            .unwrap();
    assert_eq!(Value::Array(captures), expected);
}
