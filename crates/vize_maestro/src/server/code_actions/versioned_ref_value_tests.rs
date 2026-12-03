use super::{MaestroServer, code_actions};
use tower_lsp::{
    LspService,
    lsp_types::{
        ClientCapabilities, CodeActionContext, CodeActionParams, DocumentChanges, OneOf,
        PartialResultParams, Position, Range, TextDocumentContentChangeEvent,
        TextDocumentIdentifier, Url, WorkDoneProgressParams, WorkspaceClientCapabilities,
        WorkspaceEditClientCapabilities,
    },
};

const BARE: &str = "<script setup lang=\"ts\">\nimport { ref } from 'vue';\nconst count = ref(0);\nconst icon = '🌸'; console.log(count);\n</script>\n<template><p>{{ count }}</p></template>\n";
const VALUE: &str = "<script setup lang=\"ts\">\nimport { ref } from 'vue';\nconst count = ref(0);\nconst icon = '🌸'; console.log(count.value);\n</script>\n<template><p>{{ count }}</p></template>\n";

fn expected(uri: &Url, line: u32, version: Option<i32>, unwrapping: bool) -> serde_json::Value {
    let edits = serde_json::json!([{
        "range":{"start":{"line":line,"character":36},
            "end":{"line":line,"character":if unwrapping { 42 } else { 36 }}},
        "newText":if unwrapping { "" } else { ".value" }
    }]);
    let edit = match version {
        Some(version) => serde_json::json!({"documentChanges":[{
            "textDocument":{"uri":uri,"version":version},"edits":edits
        }]}),
        None => serde_json::json!({"changes":{(uri.as_str()):edits}}),
    };
    let mut action = serde_json::json!({
        "title":if unwrapping { "Unwrap `.value` from `count`" } else { "Wrap `count` with `.value`" },
        "kind":"quickfix","edit":edit
    });
    if !unwrapping {
        action["isPreferred"] = true.into();
    }
    serde_json::json!([action])
}

#[test]
fn ref_value_dispatch_binds_changed_and_reopened_actions_only_for_advertised_clients() {
    for newline in ["\n", "\r\n"] {
        for unwrapping in [false, true] {
            for capability in [None, Some(false), Some(true)] {
                let (service, _socket) = LspService::new(MaestroServer::new);
                let server = service.inner();
                server.state.apply_lsp_initialization_options(Some(
                    &serde_json::json!({"typecheck":false}),
                ));
                server
                    .state
                    .record_client_capabilities(&ClientCapabilities {
                        workspace: capability.map(|document_changes| WorkspaceClientCapabilities {
                            workspace_edit: Some(WorkspaceEditClientCapabilities {
                                document_changes: Some(document_changes),
                                ..Default::default()
                            }),
                            ..Default::default()
                        }),
                        ..Default::default()
                    });
                let uri = Url::parse("file:///DispatchRef.vue").unwrap();
                let original = if unwrapping { VALUE } else { BARE }.replace('\n', newline);
                server
                    .state
                    .documents
                    .open(uri.clone(), original.clone(), 7, "vue".into());
                for (blanks, version) in [(0, 7), (1, 8), (2, 1)] {
                    let authored = format!("{}{original}", newline.repeat(blanks));
                    if version == 8 {
                        assert!(server.state.documents.apply_changes(
                            &uri,
                            vec![TextDocumentContentChangeEvent {
                                range: None,
                                range_length: None,
                                text: authored.clone()
                            }],
                            version
                        ));
                    } else if version == 1 {
                        server.state.documents.close(&uri);
                        server.state.documents.open(
                            uri.clone(),
                            authored.clone(),
                            version,
                            "vue".into(),
                        );
                    }
                    server.state.update_virtual_docs(&uri, &authored);
                    let position =
                        Position::new(3 + blanks as u32, if unwrapping { 39 } else { 33 });
                    let params = CodeActionParams {
                        text_document: TextDocumentIdentifier { uri: uri.clone() },
                        range: Range::new(position, position),
                        context: CodeActionContext {
                            diagnostics: Vec::new(),
                            ..Default::default()
                        },
                        work_done_progress_params: WorkDoneProgressParams::default(),
                        partial_result_params: PartialResultParams::default(),
                    };
                    let actions =
                        futures::executor::block_on(code_actions(server, &params)).unwrap();
                    assert_eq!(
                        serde_json::to_value(&actions).unwrap(),
                        expected(
                            &uri,
                            3 + blanks as u32,
                            (capability == Some(true)).then_some(version),
                            unwrapping
                        )
                    );
                    assert_eq!(server.state.documents.text(&uri).unwrap(), authored);
                    let [tower_lsp::lsp_types::CodeActionOrCommand::CodeAction(action)] =
                        actions.as_slice()
                    else {
                        panic!("one complete ref action expected");
                    };
                    let edit = action.edit.as_ref().unwrap();
                    let selected = if capability == Some(true) {
                        assert!(edit.changes.is_none());
                        let Some(DocumentChanges::Edits(documents)) = &edit.document_changes else {
                            panic!("versioned edits missing");
                        };
                        assert_eq!(documents.len(), 1);
                        assert_eq!(documents[0].text_document.uri, uri);
                        assert_eq!(documents[0].text_document.version, Some(version));
                        let [OneOf::Left(edit)] = documents[0].edits.as_slice() else {
                            panic!("one checked edit expected");
                        };
                        edit
                    } else {
                        assert!(edit.document_changes.is_none());
                        let [edit] = edit.changes.as_ref().unwrap()[&uri].as_slice() else {
                            panic!("one legacy edit expected");
                        };
                        edit
                    };
                    let start = authored
                        .find(if unwrapping {
                            "count.value);"
                        } else {
                            "count);"
                        })
                        .unwrap()
                        + 5;
                    let mut applied = authored.clone();
                    applied.replace_range(
                        start..start + if unwrapping { 6 } else { 0 },
                        &selected.new_text,
                    );
                    let fixed = if unwrapping { BARE } else { VALUE }.replace('\n', newline);
                    assert_eq!(applied, format!("{}{fixed}", newline.repeat(blanks)));
                }
            }
        }
    }
}
