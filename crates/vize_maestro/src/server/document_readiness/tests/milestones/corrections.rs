//! Rejected receive-order events cannot retire the current authored source.
use super::*;

#[test]
fn accepted_v3_then_rejected_v2_keeps_complete_diagnostics_and_closed_reopen_ownership() {
    let (case, expected) = readiness_fixture();
    let events = readiness_events();
    let accepted = events["authority"]["acceptedVersion"].as_i64().unwrap();
    let rejected = events["authority"]["rejectedVersion"].as_i64().unwrap();
    assert_eq!((accepted, rejected), (3, 2));
    let root = tempfile::tempdir().unwrap();
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    std::fs::write(
        root.path().join("App.vue"),
        case["files"]["App.vue"].as_str().unwrap(),
    )
    .unwrap();
    let mut transport = Transport::new(true);
    initialize(
        &mut transport,
        root.path(),
        case["initializationOptions"].clone(),
    );
    let admitted = hold(&uri, false);
    open(&transport, &uri, &case["files"]["App.vue"], 1);
    transport.until(|_| admitted.entered.lock().is_some());
    let state = admitted.entered.lock().as_ref().unwrap().clone();
    admitted.release.send(()).unwrap();
    lens(&transport, &uri, 2);
    assert_eq!(result(&mut transport, 2), expected[0]["result"]);
    // Queue both events before driving the real Service.call/100/4 transport.
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{
        "textDocument":{"uri":uri,"version":accepted},"contentChanges":case["steps"][2]["contentChanges"]
    }}));
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{
        "textDocument":{"uri":uri,"version":rejected},"contentChanges":[{"text":events["authority"]["rejectedText"]}]
    }}));
    lens(&transport, &uri, 3);
    assert_eq!(result(&mut transport, 3), expected[1]["result"]);
    let diagnostics = |t: &Transport| {
        t.messages()
            .into_iter()
            .filter(|m| {
                m["method"] == "textDocument/publishDiagnostics"
                    && m["params"]["uri"] == uri.as_str()
                    && m["params"]["version"] == accepted
            })
            .collect::<Vec<_>>()
    };
    transport.until(|t| !diagnostics(t).is_empty());
    assert_eq!(
        diagnostics(&transport),
        vec![
            json!({"jsonrpc":"2.0","method":"textDocument/publishDiagnostics",
        "params":{"uri":uri,"version":accepted,"diagnostics":[]}})
        ]
    );
    let owner = transport
        .readiness
        .accepted
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    let ingress = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    assert!(!Arc::ptr_eq(&owner, &ingress));
    assert_eq!(state.documents.version(&uri), Some(3));
    assert_eq!(
        state.documents.text_snapshot(&uri).unwrap().as_str(),
        case["steps"][2]["contentChanges"][0]["text"]
            .as_str()
            .unwrap()
    );
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}));
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{
        "textDocument":{"uri":uri,"version":rejected},"contentChanges":[{"text":events["authority"]["rejectedText"]}]
    }}));
    lens(&transport, &uri, 4);
    assert_eq!(result(&mut transport, 4), Value::Null);
    transport.until(|t| {
        t.readiness.current.lock().get(&uri).is_none()
            && t.readiness.accepted.lock().get(&uri).is_none()
    });
    assert!(transport.readiness.accepted.lock().get(&uri).is_none());
    // An already-closed notification cleans up without minting live authority.
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}));
    lens(&transport, &uri, 6);
    assert_eq!(result(&mut transport, 6), Value::Null);
    assert!(transport.readiness.accepted.lock().get(&uri).is_none());
    open(
        &transport,
        &uri,
        &case["steps"][2]["contentChanges"][0]["text"],
        1,
    );
    lens(&transport, &uri, 5);
    assert_eq!(result(&mut transport, 5), expected[1]["result"]);
    assert!(!Arc::ptr_eq(
        &owner,
        transport.readiness.accepted.lock().get(&uri).unwrap()
    ));
}

#[test]
fn dropped_workspace_predecessor_resolves_refusal_without_minting_source_authority() {
    let owner = SharedReadiness::default();
    let uri = Url::parse("file:///dropped-workspace.vue").unwrap();
    let (_, notification) = owner.begin(uri.clone(), false);
    let request = serde_json::from_value(
        json!({"jsonrpc":"2.0","id":1,"method":"workspace/symbol","params":{"query":""}}),
    )
    .unwrap();
    let scope = super::super::super::requests::capture(&owner, &request).unwrap();
    let mut pending = Box::pin(context::run(owner.before_request(), Some(scope)));
    let mut cx = Context::from_waker(futures::task::noop_waker_ref());
    assert!(matches!(
        std::future::Future::poll(pending.as_mut(), &mut cx),
        Poll::Pending
    ));
    drop(notification);
    assert_eq!(
        crate::runtime::block_on(pending).err().unwrap().code,
        tower_lsp::jsonrpc::ErrorCode::ContentModified
    );
    assert!(owner.accepted.lock().is_empty());
    let (_, no_op) = owner.begin(uri.clone(), true);
    no_op
        .scope(false)
        .unchanged(&crate::document::DocumentStore::new());
    assert_eq!(
        crate::runtime::block_on(owner.before_read(&uri))
            .err()
            .unwrap()
            .code,
        tower_lsp::jsonrpc::ErrorCode::ContentModified
    );
    drop(no_op);
    assert!(owner.accepted.lock().is_empty());
    let (_, next) = owner.begin(uri.clone(), false);
    next.scope(false).accepted();
    next.scope(false)
        .prepared(&crate::document::DocumentStore::new());
    assert!(crate::runtime::block_on(owner.before_read(&uri)).is_ok());
}

#[test]
fn renamed_raw_uri_retires_only_its_absent_live_authority_and_rejected_change_stays_closed() {
    let (case, expected) = readiness_fixture();
    assert_eq!(
        readiness_events()["authority"]["orphanLiveOwnerRetires"],
        true
    );
    let root = tempfile::tempdir().unwrap();
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    let moved = Url::from_file_path(root.path().join("Moved.vue")).unwrap();
    std::fs::write(
        root.path().join("App.vue"),
        case["files"]["App.vue"].as_str().unwrap(),
    )
    .unwrap();
    let mut t = Transport::new(true);
    initialize(&mut t, root.path(), case["initializationOptions"].clone());
    let admitted = hold(&uri, false);
    open(&t, &uri, &case["files"]["App.vue"], 1);
    t.until(|_| admitted.entered.lock().is_some());
    let state = admitted.entered.lock().as_ref().unwrap().clone();
    admitted.release.send(()).unwrap();
    lens(&t, &uri, 2);
    assert_eq!(result(&mut t, 2), expected[0]["result"]);
    let old = t.readiness.accepted.lock().get(&uri).unwrap().clone();
    // Exercise the production raw rename which lies outside these three
    // lifecycle hooks. This is not full workspace-rename/backend qualification.
    assert!(state.rename_document(&uri, moved.clone()));
    assert_eq!(state.documents.text_snapshot(&uri), None);
    assert_eq!(state.documents.version(&moved), Some(1));
    t.send(json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}));
    lens(&t, &uri, 3);
    assert_eq!(result(&mut t, 3), Value::Null);
    assert!(t.readiness.accepted.lock().get(&uri).is_none());
    t.send(
        json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{
            "textDocument":{"uri":uri,"version":2},"contentChanges":[{"text":"rejected"}]
        }}),
    );
    lens(&t, &uri, 4);
    assert_eq!(result(&mut t, 4), Value::Null);
    t.until(|t| t.readiness.current.lock().get(&uri).is_none());
    assert_eq!(
        state.documents.text_snapshot(&moved).unwrap().as_str(),
        case["files"]["App.vue"].as_str().unwrap()
    );
    open(&t, &uri, &case["steps"][2]["contentChanges"][0]["text"], 1);
    lens(&t, &uri, 5);
    assert_eq!(result(&mut t, 5), expected[1]["result"]);
    assert!(!Arc::ptr_eq(
        &old,
        t.readiness.accepted.lock().get(&uri).unwrap()
    ));
    let live = t.readiness.accepted.lock().get(&uri).unwrap().clone();
    let stale = OwnedNotification {
        owner: t.readiness.clone(),
        uri: uri.clone(),
        generation: old,
        inherited: true,
    };
    stale.retire_absent_live_owner(&state.documents);
    assert!(Arc::ptr_eq(
        &live,
        t.readiness.accepted.lock().get(&uri).unwrap()
    ));
}
