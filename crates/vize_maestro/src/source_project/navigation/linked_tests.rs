//! Genuine linked owners are available without enabling the full SFC File worker.
use super::{NativeNavigationProject, SourceQueryProject};
use crate::{runtime::block_on, server::ServerState};
use std::sync::{Arc, atomic::Ordering};
use tower_lsp::lsp_types::{LinkedEditingRanges, Position, Range, Url};

#[test]
fn linked_default_provider_reuses_original_owners_and_retires_at_real_host_boundary() {
    let uri = Url::parse("file:///App.vue").unwrap();
    let state = Arc::new(ServerState::new());
    state.documents.open(
        uri.clone(),
        "<template><p></p></template>".into(),
        1,
        "vue".into(),
    );
    let project = NativeNavigationProject::new(SourceQueryProject::new_server(Arc::clone(&state)));
    let expected = Some(LinkedEditingRanges {
        ranges: vec![
            Range::new(Position::new(0, 11), Position::new(0, 12)),
            Range::new(Position::new(0, 15), Position::new(0, 16)),
        ],
        word_pattern: None,
    });
    assert_eq!(
        block_on(project.linked_editing(&uri, Position::new(0, 11))),
        Ok(expected.clone())
    );
    let worker = Arc::clone(
        project
            .names_workers
            .lock()
            .get(&uri)
            .unwrap()
            .result
            .as_ref()
            .unwrap(),
    );
    let original = block_on(worker.names_inspect()).unwrap();
    assert_eq!(original.productions, 1);
    assert_ne!(original.descriptor, 0);
    assert_ne!(original.selected, 0);
    assert_ne!(original.component, 0);
    assert_eq!(
        block_on(project.linked_editing(&uri, Position::new(0, 16))),
        Ok(expected)
    );
    assert_eq!(block_on(worker.names_inspect()).unwrap(), original);
    assert!(project.workers.lock().is_empty());
    assert!(project.selected_workers.lock().is_empty());
    state.documents.close(&uri);
    project.notify_host_change(&uri);
    worker.wait_exit();
    assert!(project.names_workers.lock().is_empty());
    assert_eq!(project.live.load(Ordering::Acquire), 0);
}

#[test]
fn arbitrary_vue_uri_wire_close_retires_the_actual_names_owner_in_default_builds() {
    use crate::server::{MaestroServer, build_lsp_service};
    use serde_json::{Value, json};
    use tower::Service;
    use tower_lsp::LspService;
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
    let (mut service, socket) = build_lsp_service();
    drop(socket);
    let initialized = send(&mut service,json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"capabilities":{},"initializationOptions":{"nativeLinkedEditing":true,"lint":false,"typecheck":false,"ecosystem":false}}})).unwrap();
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
    let target = "file:///App.custom";
    let uri = Url::parse(target).unwrap();
    assert_eq!(
        send(
            &mut service,
            json!({"jsonrpc":"2.0","method":"textDocument/didOpen","params":{"textDocument":{"uri":target,"languageId":"vue","version":1,"text":"<template><p></p></template>"}}})
        ),
        None
    );
    assert_eq!(
        send(
            &mut service,
            json!({"jsonrpc":"2.0","id":2,"method":"textDocument/linkedEditingRange","params":{"textDocument":{"uri":target},"position":{"line":0,"character":11}}})
        ),
        Some(
            json!({"jsonrpc":"2.0","id":2,"result":{"ranges":[{"start":{"line":0,"character":11},"end":{"line":0,"character":12}},{"start":{"line":0,"character":15},"end":{"line":0,"character":16}}]}})
        )
    );
    let project = service.inner().native_navigation_project().unwrap();
    let worker = Arc::clone(
        project
            .names_workers
            .lock()
            .get(&uri)
            .unwrap()
            .result
            .as_ref()
            .unwrap(),
    );
    let snapshot = Arc::downgrade(&project.names_workers.lock().get(&uri).unwrap().snapshot);
    assert_eq!(
        send(
            &mut service,
            json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":target}}})
        ),
        None
    );
    worker.wait_exit();
    let project = service.inner().native_navigation_project().unwrap();
    assert!(project.names_workers.lock().is_empty());
    assert_eq!(project.live.load(Ordering::Acquire), 0);
    drop(worker);
    assert!(snapshot.upgrade().is_none());
}
