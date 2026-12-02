use super::{MaestroServer, code_actions};
use tower_lsp::{
    LspService,
    lsp_types::{
        ClientCapabilities, CodeActionContext, CodeActionParams, PartialResultParams, Position,
        Range, TextDocumentContentChangeEvent, TextDocumentIdentifier, Url, WorkDoneProgressParams,
        WorkspaceClientCapabilities, WorkspaceEditClientCapabilities,
    },
};

const ORIGINAL: &str = "const C = () => <div    class=\"a\">x</div>;\n";
const CHANGED: &str = "\r\n  const C = () => <div    class=\"a\">x</div>;\r\n";
const REOPENED: &str = "// 雪🌸\r\nconst C = () => <div title=\"雪🌸\"    class=\"a\">x</div>;\r\n";

fn params(uri: &Url, line: u32, start: u32) -> CodeActionParams {
    CodeActionParams {
        text_document: TextDocumentIdentifier { uri: uri.clone() },
        range: Range::new(Position::new(line, start), Position::new(line, start + 4)),
        context: CodeActionContext {
            diagnostics: Vec::new(),
            ..Default::default()
        },
        work_done_progress_params: WorkDoneProgressParams::default(),
        partial_result_params: PartialResultParams::default(),
    }
}

fn expected(uri: &Url, line: u32, start: u32, version: Option<i32>) -> serde_json::Value {
    let edits = serde_json::json!([{
        "range":{"start":{"line":line,"character":start},"end":{"line":line,"character":start+4}},
        "newText":" "
    }]);
    let edit = match version {
        Some(version) => serde_json::json!({"documentChanges":[{
            "textDocument":{"uri":uri,"version":version},"edits":edits
        }]}),
        None => serde_json::json!({"changes":{(uri.as_str()):edits}}),
    };
    serde_json::json!([{
        "title":"Fix: Replace multiple spaces with single space",
        "kind":"quickfix","isPreferred":true,"edit":edit
    }])
}

#[test]
fn jsx_dispatch_binds_each_actual_revision_only_for_advertised_document_changes() {
    for path in ["file:///Dispatch.jsx", "file:///Dispatch.tsx"] {
        for capability in [None, Some(false), Some(true)] {
            let (service, _socket) = LspService::new(MaestroServer::new);
            let server = service.inner();
            server
                .state
                .apply_lsp_initialization_options(Some(&serde_json::json!({"typecheck":false})));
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
            let uri = Url::parse(path).unwrap();
            server
                .state
                .documents
                .open(uri.clone(), ORIGINAL.into(), 7, "typescriptreact".into());
            for (source, line, start, version) in [
                (ORIGINAL, 0, 20, 7),
                (CHANGED, 1, 22, 8),
                (REOPENED, 1, 32, 1),
            ] {
                if version == 8 {
                    assert!(server.state.documents.apply_changes(
                        &uri,
                        vec![TextDocumentContentChangeEvent {
                            range: None,
                            range_length: None,
                            text: source.into(),
                        }],
                        version
                    ));
                } else if version == 1 {
                    server.state.documents.close(&uri);
                    server.state.documents.open(
                        uri.clone(),
                        source.into(),
                        version,
                        "typescriptreact".into(),
                    );
                }
                let response =
                    futures::executor::block_on(code_actions(server, &params(&uri, line, start)))
                        .unwrap();
                assert_eq!(
                    serde_json::to_value(response).unwrap(),
                    expected(
                        &uri,
                        line,
                        start,
                        (capability == Some(true)).then_some(version)
                    )
                );
                assert_eq!(server.state.documents.text(&uri).unwrap(), source);
            }
            // Apply the whole authored replacement, then demand the complete empty result.
            let fixed = "// 雪🌸\r\nconst C = () => <div title=\"雪🌸\" class=\"a\">x</div>;\r\n";
            assert!(server.state.documents.apply_changes(
                &uri,
                vec![TextDocumentContentChangeEvent {
                    range: None,
                    range_length: None,
                    text: fixed.into(),
                }],
                2
            ));
            let response = futures::executor::block_on(code_actions(server, &params(&uri, 1, 32)));
            assert!(response.is_none(), "{response:#?}");
            assert_eq!(server.state.documents.text(&uri).unwrap(), fixed);
        }
    }
}
