//! Prospective full-packet oracle, never generated from the observed response.
//!
//! TypeScript-Go 89d5d5b2849a0db0957065889ca58536fa6d2e4a supplies the
//! title/metadata in internal/ls/codeactions.go and the import deletion range
//! in organizeimports.go + change/trackerimpl.go (exclude leading trivia,
//! include one trailing line break). Hosted execution must qualify the actual
//! configured runtime; this source derivation is not a runtime capture.

use super::{
    CodeActionKind, CodeActionService, IdeContext, Url, apply_for_version,
    resolve_test_tsgo_binary, snapshot_stamp, state_for_fixture, write_corsa_config,
    write_vue_test_package,
};
use tower_lsp::lsp_types::TextDocumentContentChangeEvent;

fn source(newline: &str, blank_lines: usize, fixed: bool) -> String {
    let mut text = newline.repeat(blank_lines);
    text.push_str("<script setup lang=\"ts\">");
    text.push_str(newline);
    text.push_str("/*🌸*/ ");
    if !fixed {
        text.push_str("import { unused } from \"./lib\";");
        text.push_str(newline);
    }
    text.push_str("const icon = '🌸';");
    text.push_str(newline);
    text.push_str("</script>");
    text.push_str(newline);
    text.push_str("<template><p>{{ icon }}</p></template>");
    text.push_str(newline);
    text
}

fn expected(uri: &Url, blank_lines: usize, version: i32) -> serde_json::Value {
    serde_json::json!([{
        "title":"Organize Imports","kind":"source.organizeImports",
        "edit":{"documentChanges":[{
            "textDocument":{"uri":uri,"version":version},"edits":[{
                "range":{"start":{"line":blank_lines+1,"character":7},"end":{"line":blank_lines+2,"character":0}},
                "newText":""
            }]
        }]}
    }])
}

#[test]
#[ignore = "requires the pinned native action qualification runtime; run this exact named law"]
fn real_tsgo_actions_keep_full_packets_for_lf_cr_crlf_unicode_changes_and_reopens() {
    // No missing-runtime return: an explicitly selected qualification cannot
    // pass without starting the real configured TypeScript runtime.
    let runtime = resolve_test_tsgo_binary().expect("native packet qualification requires tsgo");
    crate::runtime::block_on(async {
        let mut positive_packets = 0;
        let mut negative_packets = 0;
        for newline in ["\n", "\r", "\r\n"] {
            let project = crate::test_support::tempdir().unwrap();
            let root = project.path();
            std::fs::create_dir_all(root.join("src")).unwrap();
            write_vue_test_package(root);
            write_corsa_config(root, &runtime);
            std::fs::write(root.join("tsconfig.json"),r#"{"compilerOptions":{"strict":true,"module":"ESNext","moduleResolution":"bundler","target":"ES2022","noEmit":true},"include":["src/**/*"]}"#).unwrap();
            std::fs::write(root.join("src/lib.ts"), "export const unused = 1;\n").unwrap();
            let file = root.join("src/Native.vue");
            let original = source(newline, 0, false);
            std::fs::write(&file, &original).unwrap();
            let uri = Url::from_file_path(&file).unwrap();
            let state = state_for_fixture(root, &uri, &original);
            state.load_workspace_config(root);
            state
                .documents
                .open(uri.clone(), original.clone(), 7, "vue".into());
            state.update_virtual_docs(&uri, &original);
            let captured = IdeContext::new(&state, &uri, 0).unwrap();
            let (old_revision, old_version) = snapshot_stamp(&captured);
            let kind = CodeActionKind::from("source.organizeImports".to_owned());
            for (blank_lines, version) in [(0, 7), (1, 8), (2, 1)] {
                let authored = source(newline, blank_lines, false);
                if blank_lines == 1 {
                    assert!(state.documents.apply_changes(
                        &uri,
                        vec![TextDocumentContentChangeEvent {
                            range: None,
                            range_length: None,
                            text: authored.clone()
                        }],
                        version
                    ));
                } else if blank_lines == 2 {
                    state.documents.close(&uri);
                    let absent = CodeActionService::native_source_actions(
                        &captured,
                        std::slice::from_ref(&kind),
                        old_revision,
                        old_version,
                    )
                    .await;
                    assert_eq!(serde_json::to_value(absent).unwrap(), serde_json::json!([]));
                    negative_packets += 1;
                    state
                        .documents
                        .open(uri.clone(), authored.clone(), version, "vue".into());
                }
                std::fs::write(&file, &authored).unwrap();
                state.update_virtual_docs(&uri, &authored);
                if blank_lines > 0 {
                    let stale = CodeActionService::native_source_actions(
                        &captured,
                        std::slice::from_ref(&kind),
                        old_revision,
                        old_version,
                    )
                    .await;
                    assert_eq!(serde_json::to_value(stale).unwrap(), serde_json::json!([]));
                    negative_packets += 1;
                }
                let ctx = IdeContext::new(&state, &uri, 0).unwrap();
                let (revision, actual_version) = snapshot_stamp(&ctx);
                assert_eq!(
                    actual_version, version,
                    "authored open/change/reopen client version"
                );
                let actual = CodeActionService::native_source_actions(
                    &ctx,
                    std::slice::from_ref(&kind),
                    revision,
                    actual_version,
                )
                .await;
                eprintln!(
                    "whole real-tsgo packet newline={newline:?},blank_lines={blank_lines},version={version}: {actual:#?}"
                );
                assert_eq!(
                    serde_json::to_value(&actual).unwrap(),
                    expected(&uri, blank_lines, version)
                );
                assert_eq!(
                    apply_for_version(&authored, actual.first().unwrap(), version),
                    source(newline, blank_lines, true)
                );
                assert_eq!(state.documents.text(&uri).unwrap(), authored);
                positive_packets += 1;
                let wrong_version = CodeActionService::native_source_actions(
                    &ctx,
                    std::slice::from_ref(&kind),
                    revision,
                    version + 1,
                )
                .await;
                assert_eq!(
                    serde_json::to_value(wrong_version).unwrap(),
                    serde_json::json!([])
                );
                negative_packets += 1;
            }
            state
                .get_corsa_bridge()
                .await
                .unwrap()
                .shutdown()
                .await
                .unwrap();
        }
        assert_eq!((positive_packets, negative_packets), (9, 18));
    });
}
