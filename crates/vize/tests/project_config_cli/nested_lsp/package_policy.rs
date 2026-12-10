//! A nested package without its own Vite config keeps the workspace root's lint
//! policy and `entries` overrides in the editor, exactly as `vize lint` does.
use super::{LspProcess, Value, file_uri, finish, json, write};
use std::{path::Path, process::Command};

const CONFIG: &str = r#"export default {
  vue: {
    linter: { rules: { "vue/component-file-name-casing": "error" } },
    entries: [{ files: ["**/*.test.vue"], linter: { rules: { "vue/component-file-name-casing": "off" } } }],
  },
};
"#;
const SOURCE: &str = "<template>\n  <div />\n</template>\n";
const FILES: [&str; 2] = [
    "packages/pkg/src/components/Probe.test.vue",
    "packages/pkg/src/components/probe_control.vue",
];
const CASING: &str = "vue/component-file-name-casing";

fn cli_rules(root: &Path) -> Vec<Vec<Value>> {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .args(["lint", "-f", "json"])
        .args(FILES)
        .output()
        .unwrap();
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    FILES
        .iter()
        .map(|file| {
            report
                .as_array()
                .unwrap()
                .iter()
                .filter(|entry| entry["file"] == *file)
                .flat_map(|entry| entry["messages"].as_array().unwrap().iter())
                .map(|message| message["ruleId"].clone())
                .collect()
        })
        .collect()
}

fn editor_rules(root: &Path) -> Vec<Vec<Value>> {
    let mut lsp = LspProcess::spawn(root);
    lsp.send(
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{
            "processId":null,"rootUri":file_uri(root),"capabilities":{},
            "initializationOptions":{"editor":true,"lint":true,"typecheck":false}
        }}),
    );
    assert!(lsp.recv_response(1)["error"].is_null());
    lsp.send(json!({"jsonrpc":"2.0","method":"initialized","params":{}}));
    let rules = FILES
        .iter()
        .map(|file| {
            let uri = file_uri(&root.join(file));
            lsp.send(
                json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{
                    "textDocument":{"uri":uri,"languageId":"vue","version":1,"text":SOURCE}
                }}),
            );
            let publication = lsp.recv_matching(|message| {
                message["method"] == "textDocument/publishDiagnostics"
                    && message["params"]["uri"] == uri.as_str()
                    && message["params"]["version"] == 1
            });
            publication["params"]["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|diagnostic| diagnostic["source"] == "vize/lint")
                .map(|diagnostic| diagnostic["code"].clone())
                .collect()
        })
        .collect();
    finish(lsp);
    rules
}

#[test]
fn nested_package_keeps_root_entries_in_cli_and_editor() {
    // The control has no nested manifest; both must report the same packets.
    for nested_package in [true, false] {
        let project = tempfile::tempdir().unwrap();
        let root = project.path();
        write(root, "package.json", r#"{"private":true,"type":"module"}"#);
        write(root, "vite.config.ts", CONFIG);
        if nested_package {
            write(
                root,
                "packages/pkg/package.json",
                r#"{"name":"pkg","private":true}"#,
            );
        }
        for file in FILES {
            write(root, file, SOURCE);
        }
        let expected = vec![vec![], vec![json!(CASING)]];
        assert_eq!(
            cli_rules(root),
            expected,
            "nested package: {nested_package}"
        );
        assert_eq!(
            editor_rules(root),
            expected,
            "nested package: {nested_package}"
        );
    }
}
