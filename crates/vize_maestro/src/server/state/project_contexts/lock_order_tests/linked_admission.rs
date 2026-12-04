//! Actual root admission may suspend before an original linked query starts.
use super::*;
use crate::{
    runtime::block_on,
    server::{MaestroServer, build_lsp_service},
};
use serde_json::{Value, json};
use std::{future::Future, task::Context};
use tower::Service;
use tower_lsp::LspService;

const SOURCE: &str = "<template><p></p></template>";
fn send(service: &mut LspService<MaestroServer>, value: Value) -> Option<Value> {
    block_on(async {
        futures::future::poll_fn(|cx| service.poll_ready(cx))
            .await
            .unwrap();
        service
            .call(serde_json::from_value(value).unwrap())
            .await
            .unwrap()
            .map(|response| serde_json::to_value(response).unwrap())
    })
}
fn setup() -> (
    tempfile::TempDir,
    LspService<MaestroServer>,
    Arc<ServerState>,
    Url,
) {
    let root = tempfile::tempdir().unwrap();
    std::fs::write(
        root.path().join("vite.config.mjs"),
        "export default { vue: {} };",
    )
    .unwrap();
    let (mut service, socket) = build_lsp_service();
    drop(socket);
    let initialized=send(&mut service,json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"rootUri":Url::from_file_path(root.path()).unwrap(),"capabilities":{},"initializationOptions":{"nativeLinkedEditing":true,"lint":false,"typecheck":false,"ecosystem":false}}})).unwrap();
    assert_eq!(
        initialized["result"]["capabilities"]["linkedEditingRangeProvider"],
        json!(true)
    );
    assert_eq!(
        send(
            &mut service,
            json!({"jsonrpc":"2.0","method":"initialized","params":{}})
        ),
        None
    );
    let state = Arc::clone(&service.inner().state);
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    std::fs::write(uri.to_file_path().unwrap(), SOURCE).unwrap();
    assert_eq!(
        send(
            &mut service,
            json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":uri,"languageId":"vue","version":1,"text":SOURCE}}})
        ),
        None
    );
    assert_eq!(
        state.document_configuration_root(&uri),
        Some(root.path().to_path_buf())
    );
    (root, service, state, uri)
}
fn linked(uri: &Url, id: i32) -> Value {
    json!({"jsonrpc":"2.0","id":id,"method":"textDocument/linkedEditingRange","params":{"textDocument":{"uri":uri},"position":{"line":0,"character":11}}})
}
fn pair(id: i32, end: u32, close_start: u32, close_end: u32) -> Value {
    json!({"jsonrpc":"2.0","id":id,"result":{"ranges":[{"start":{"line":0,"character":11},"end":{"line":0,"character":end}},{"start":{"line":0,"character":close_start},"end":{"line":0,"character":close_end}}]}})
}

#[test]
fn same_uri_edit_during_actual_root_admission_cannot_interpret_old_position_on_new_source() {
    let (root, mut service, state, uri) = setup();
    let gates = state.config_reload_gates(&[root.path().to_path_buf()]);
    let held = block_on(gates[0].lock());
    let request = serde_json::from_value(linked(&uri, 2)).unwrap();
    let mut pending = Box::pin(service.call(request));
    let mut context = Context::from_waker(futures::task::noop_waker_ref());
    assert!(pending.as_mut().poll(&mut context).is_pending());
    let changed = "<template><span></span></template>";
    let notification = json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{"textDocument":{"uri":uri,"version":2},"contentChanges":[{"text":changed}]}});
    let mut changing = Box::pin(service.call(serde_json::from_value(notification).unwrap()));
    assert!(changing.as_mut().poll(&mut context).is_pending());
    assert_eq!(
        state
            .documents
            .text_snapshot(&uri)
            .as_deref()
            .map(|text| text.as_str()),
        Some(changed)
    );
    drop(held);
    assert_eq!(
        serde_json::to_value(block_on(pending).unwrap().unwrap()).unwrap(),
        json!({"jsonrpc":"2.0","id":2,"error":{"code":-32801,"message":"Content modified"}})
    );
    assert_eq!(block_on(changing).unwrap(), None);
    assert_eq!(
        send(&mut service, linked(&uri, 3)),
        Some(pair(3, 15, 18, 22))
    );
}

#[test]
fn unrelated_document_edit_during_actual_root_admission_preserves_full_linked_response() {
    let (root, mut service, state, uri) = setup();
    let gates = state.config_reload_gates(&[root.path().to_path_buf()]);
    let held = block_on(gates[0].lock());
    let mut pending = Box::pin(service.call(serde_json::from_value(linked(&uri, 2)).unwrap()));
    let mut context = Context::from_waker(futures::task::noop_waker_ref());
    assert!(pending.as_mut().poll(&mut context).is_pending());
    let other = Url::from_file_path(root.path().join("Other.vue")).unwrap();
    let notification = json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":other,"languageId":"vue","version":1,"text":SOURCE}}});
    let mut opening = Box::pin(service.call(serde_json::from_value(notification).unwrap()));
    assert!(opening.as_mut().poll(&mut context).is_pending());
    assert_eq!(
        state
            .documents
            .text_snapshot(&other)
            .as_deref()
            .map(|text| text.as_str()),
        Some(SOURCE)
    );
    drop(held);
    assert_eq!(
        serde_json::to_value(block_on(pending).unwrap().unwrap()).unwrap(),
        pair(2, 12, 15, 16)
    );
    assert_eq!(block_on(opening).unwrap(), None);
}

#[test]
fn actual_wire_cancellation_during_root_admission_keeps_complete_existing_error_envelope() {
    let (root, mut service, state, uri) = setup();
    let gates = state.config_reload_gates(&[root.path().to_path_buf()]);
    let held = block_on(gates[0].lock());
    let mut pending = Box::pin(service.call(serde_json::from_value(linked(&uri, 2)).unwrap()));
    let mut context = Context::from_waker(futures::task::noop_waker_ref());
    assert!(pending.as_mut().poll(&mut context).is_pending());
    assert_eq!(
        send(
            &mut service,
            json!({"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":2}})
        ),
        None
    );
    assert_eq!(
        serde_json::to_value(block_on(pending).unwrap().unwrap()).unwrap(),
        json!({"jsonrpc":"2.0","id":2,"error":{"code":-32800,"message":"Canceled"}})
    );
    drop(held);
    assert_eq!(
        send(&mut service, linked(&uri, 3)),
        Some(pair(3, 12, 15, 16))
    );
}

#[test]
fn same_version_close_reopen_during_root_admission_revokes_identical_authored_bytes() {
    let (root, mut service, state, uri) = setup();
    let before = state.documents.get(&uri).unwrap().revision();
    let gates = state.config_reload_gates(&[root.path().to_path_buf()]);
    let held = block_on(gates[0].lock());
    let mut pending = Box::pin(service.call(serde_json::from_value(linked(&uri, 2)).unwrap()));
    let mut context = Context::from_waker(futures::task::noop_waker_ref());
    assert!(pending.as_mut().poll(&mut context).is_pending());
    let close = json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}});
    let mut closing = Box::pin(service.call(serde_json::from_value(close).unwrap()));
    assert!(closing.as_mut().poll(&mut context).is_pending());
    let reopen = json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":uri,"languageId":"vue","version":1,"text":SOURCE}}});
    let mut opening = Box::pin(service.call(serde_json::from_value(reopen).unwrap()));
    assert!(opening.as_mut().poll(&mut context).is_pending());
    assert_eq!(state.documents.version(&uri), Some(1));
    assert_eq!(
        state
            .documents
            .text_snapshot(&uri)
            .as_deref()
            .map(|text| text.as_str()),
        Some(SOURCE)
    );
    assert_ne!(state.documents.get(&uri).unwrap().revision(), before);
    drop(held);
    assert_eq!(
        serde_json::to_value(block_on(pending).unwrap().unwrap()).unwrap(),
        json!({"jsonrpc":"2.0","id":2,"error":{"code":-32801,"message":"Content modified"}})
    );
    assert_eq!(block_on(closing).unwrap(), None);
    assert_eq!(block_on(opening).unwrap(), None);
    assert_eq!(
        send(&mut service, linked(&uri, 3)),
        Some(pair(3, 12, 15, 16))
    );
}
