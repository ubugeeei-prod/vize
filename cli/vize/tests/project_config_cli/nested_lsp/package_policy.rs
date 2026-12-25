//! Whole public CLI/editor reports for a nested package without its own Vite
//! config: the workspace root's lint policy and `entries` overrides still apply.
use super::{LspProcess, Value, file_uri, finish, json, write};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};

const FILES: [&str; 2] = [
    "packages/pkg/src/components/Probe.test.vue",
    "packages/pkg/src/components/probe_control.vue",
];

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/lsp/nested-package-policy")
}

fn read(name: &str) -> String {
    fs::read_to_string(fixtures().join(vize_shared_lib::cstr!("{name}.txt").as_str())).unwrap()
}

fn editor(root: &Path) -> Value {
    let mut lsp = LspProcess::spawn(root);
    lsp.send(
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
            "processId":null,"rootUri":file_uri(root),"capabilities":{},
            "initializationOptions":{"editor":true,"lint":true,"typecheck":false}
        }}),
    );
    assert!(lsp.recv_response(1)["error"].is_null());
    lsp.send(json!({"jsonrpc":"2.0","method":"initialized","params":{}}));
    let diagnostics = FILES
        .iter()
        .map(|file| {
            let uri = file_uri(&root.join(file));
            lsp.send(
                json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{
                    "textDocument":{"uri":uri,"languageId":"vue","version":1,"text":read(file)}
                }}),
            );
            let publication = lsp.recv_matching(|message| {
                message["method"] == "textDocument/publishDiagnostics"
                    && message["params"]["uri"] == uri.as_str()
                    && message["params"]["version"] == 1
            });
            publication["params"]["diagnostics"].clone()
        })
        .collect();
    finish(lsp);
    Value::Array(diagnostics)
}

fn rule_ids(reports: &[Value]) -> Vec<Vec<&str>> {
    reports
        .iter()
        .map(|report| {
            report
                .as_array()
                .unwrap()
                .iter()
                .map(|item| item["ruleId"].as_str().or(item["code"].as_str()).unwrap())
                .collect()
        })
        .collect()
}

#[test]
fn nested_package_preserves_complete_cli_and_editor_lint_reports() {
    let mut captures = Vec::new();
    // The control has no nested manifest; both projects must report the same.
    for nested in [true, false] {
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        for name in [
            "package.json",
            "vite.config.ts",
            "packages/pkg/package.json",
        ]
        .into_iter()
        .chain(FILES)
        {
            if name == "packages/pkg/package.json" && !nested {
                continue;
            }
            write(root, name, &read(name));
        }
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(root)
            .args(["lint", "-f", "json"])
            .args(FILES)
            .output()
            .unwrap();
        assert_eq!(
            output.status.code(),
            Some(1),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        let cli: Value = serde_json::from_slice(&output.stdout).unwrap();
        let by_file = FILES
            .iter()
            .map(|file| {
                Value::Array(
                    cli.as_array()
                        .unwrap()
                        .iter()
                        .filter(|entry| entry["file"] == *file)
                        .flat_map(|entry| entry["messages"].as_array().unwrap().clone())
                        .collect(),
                )
            })
            .collect::<Vec<_>>();
        let diagnostics = editor(root);
        let expected = vec![vec![], vec!["vue/component-file-name-casing"]];
        assert_eq!(rule_ids(&by_file), expected, "nested package: {nested}");
        assert_eq!(
            rule_ids(diagnostics.as_array().unwrap()),
            expected,
            "nested package: {nested}"
        );
        captures.push(json!({"nestedPackage":nested,"cli":cli,"lspDiagnostics":diagnostics}));
    }
    let expected: Value =
        serde_json::from_slice(&fs::read(fixtures().join("reports.expected.json")).unwrap())
            .unwrap();
    assert_eq!(Value::Array(captures), expected);
}
