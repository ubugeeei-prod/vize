//! Diagnostic tails and transport queues cannot own authored-fact readiness.
use super::*;
use crate::server::diagnostic_publishing::CollectedDiagnostics;
use tower_lsp::lsp_types::Diagnostic;
mod corrections;
mod duplicate_close;
mod readers;
mod saves;

fn change(transport: &Transport, uri: &Url, case: &Value) {
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{
        "textDocument":{"uri":uri,"version":2},"contentChanges":case["steps"][2]["contentChanges"]
    }}));
}
#[test]
fn facts_and_next_preparation_progress_while_real_open_diagnostics_tail_is_held() {
    let (case, expected) = readiness_fixture();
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
    let tail = hold_phase(&uri, Phase::OpenTail);
    open(&transport, &uri, &case["files"]["App.vue"], 1);
    transport.until(|_| tail.entered.lock().is_some());
    let held_generation = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    lens(&transport, &uri, 2);
    assert_eq!(result(&mut transport, 2), expected[0]["result"]);
    change(&transport, &uri, &case);
    lens(&transport, &uri, 3);
    assert_eq!(result(&mut transport, 3), expected[1]["result"]);
    // Both replies precede release of the actual old notification continuation.
    tail.release.send(()).unwrap();
    transport.until(|_| held_generation.finished.load(Ordering::SeqCst));
    transport.until(|_| true);
}

#[test]
fn actual_default_queue_saturation_keeps_ingress_stamps_before_later_unpolled_change() {
    let (case, expected) = readiness_fixture();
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
    let tail = hold_phase(&uri, Phase::OpenTail);
    open(&transport, &uri, &case["files"]["App.vue"], 1);
    transport.until(|_| tail.entered.lock().is_some());
    let held_generation = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    // One held task occupies one of the four default slots. Do not drive between these
    // frames: the actual queue of 100 messages registers all four first.
    let events = readiness_events();
    assert_eq!(events["saturation"]["queueCapacity"], 100);
    assert_eq!(events["saturation"]["concurrency"], 4);
    let ids: Vec<_> = events["saturation"]["readerIds"]
        .as_array()
        .unwrap()
        .iter()
        .map(|id| id.as_i64().unwrap())
        .collect();
    assert_eq!(ids.len(), 3);
    for &id in &ids {
        lens(&transport, &uri, id);
    }
    change(&transport, &uri, &case);
    transport.until(|transport| ids.iter().all(|&id| transport.response(id).is_some()));
    for &id in &ids {
        assert_eq!(
            transport.response(id).unwrap()["error"]["code"],
            events["supersededCode"]
        );
    }
    let changed_reply = events["saturation"]["changedReplyId"].as_i64().unwrap();
    lens(&transport, &uri, changed_reply);
    assert_eq!(result(&mut transport, changed_reply), expected[1]["result"]);
    tail.release.send(()).unwrap();
    transport.until(|_| held_generation.finished.load(Ordering::SeqCst));
    transport.until(|_| true);
}

#[test]
fn ready_close_tail_cannot_block_same_version_reopen_or_enqueue_a_late_empty() {
    let (case, expected) = readiness_fixture();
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
    open(&transport, &uri, &case["files"]["App.vue"], 1);
    lens(&transport, &uri, 2);
    assert_eq!(result(&mut transport, 2), expected[0]["result"]);
    let tail = hold_phase(&uri, Phase::CloseTail);
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}));
    transport.until(|_| tail.entered.lock().is_some());
    let held_generation = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    let old = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    open(
        &transport,
        &uri,
        &case["steps"][2]["contentChanges"][0]["text"],
        1,
    );
    lens(&transport, &uri, 3);
    assert_eq!(result(&mut transport, 3), expected[1]["result"]);
    let new = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    assert!(!Arc::ptr_eq(&old, &new));
    let close_count = |t: &Transport| {
        t.messages()
            .iter()
            .filter(|m| {
                m["method"] == "textDocument/publishDiagnostics"
                    && m["params"]["uri"] == uri.as_str()
                    && m["params"]["version"].is_null()
            })
            .count()
    };
    transport.until(|transport| close_count(transport) > 0);
    let before = close_count(&transport);
    tail.release.send(()).unwrap();
    transport.until(|_| held_generation.finished.load(Ordering::SeqCst));
    transport.until(|_| true);
    lens(&transport, &uri, 4);
    assert_eq!(result(&mut transport, 4), expected[1]["result"]);
    assert_eq!(close_count(&transport), before);
    assert!(Arc::ptr_eq(
        &new,
        transport.readiness.current.lock().get(&uri).unwrap()
    ));
}

#[test]
fn real_claim_held_after_notice_yield_refuses_same_version_reopen_at_first_enqueue() {
    let (case, expected) = readiness_fixture();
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
    let owner = admitted.entered.lock().as_ref().unwrap().clone();
    admitted.release.send(()).unwrap();
    lens(&transport, &uri, 2);
    assert_eq!(result(&mut transport, 2), expected[0]["result"]);
    let generation = transport
        .readiness
        .current
        .lock()
        .get(&uri)
        .unwrap()
        .clone();
    let trigger = Arc::new(OwnedNotification {
        owner: transport.readiness.clone(),
        uri: uri.clone(),
        generation,
        inherited: true,
    });
    let server = Arc::new(transport.server.with_project_state(owner.clone()));
    // Authored payload with a genuine current source stamp and production
    // claim/enqueue. This does not start or qualify a Corsa process.
    let collected = CollectedDiagnostics {
        version: 1,
        diagnostics: vec![Diagnostic {
            message: "retired-publication-probe".into(),
            ..Diagnostic::default()
        }],
        stamp: Some(owner.corsa_request_stamp()),
        native: None,
    };
    let held = hold_phase(&uri, Phase::Publication);
    let old_uri = uri.clone();
    transport.start(
        async move {
            context::run(
                server.publish_collected_diagnostics(&old_uri, collected),
                Some(context::Scope::Notification(trigger)),
            )
            .await;
        }
        .boxed(),
    );
    transport.until(|_| held.entered.lock().is_some());
    assert!(held.claimed.load(Ordering::SeqCst));
    assert!(!transport.extra_finished);
    transport.send(json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}));
    open(
        &transport,
        &uri,
        &case["steps"][2]["contentChanges"][0]["text"],
        1,
    );
    lens(&transport, &uri, 3);
    assert_eq!(result(&mut transport, 3), expected[1]["result"]);
    held.release.send(()).unwrap();
    transport.until(|t| t.extra_finished);
    transport.until(|_| true);
    assert!(!transport.messages().iter().any(|m| {
        m["params"]["diagnostics"].as_array().is_some_and(|items| {
            items
                .iter()
                .any(|d| d["message"] == "retired-publication-probe")
        })
    }));
    assert!(!owner.has_corsa_bridge());
}
