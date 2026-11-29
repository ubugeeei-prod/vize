//! Saves keep their producer-resolved source through rejected ingress only.
use super::*;

fn save(t: &Transport, uri: &Url) {
    t.send(json!({"jsonrpc":"2.0","method":"textDocument/didSave","params":{"textDocument":{"uri":uri}}}));
}
fn reject(t: &Transport, uri: &Url) {
    t.send(json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{
        "textDocument":{"uri":uri,"version":0},"contentChanges":[{"text":"must remain rejected"}]
    }}));
}
fn packets(t: &Transport, uri: &Url) -> Vec<Value> {
    t.messages()
        .into_iter()
        .filter(|m| {
            m["method"] == "textDocument/publishDiagnostics"
                && m["params"]["uri"] == uri.as_str()
                && m["params"]["version"] == 1
        })
        .collect()
}
fn complete(uri: &Url) -> Value {
    json!({"jsonrpc":"2.0","method":"textDocument/publishDiagnostics","params":{"uri":uri,"version":1,"diagnostics":[]}})
}
fn setup() -> (tempfile::TempDir, Url, Value, Value, Transport) {
    let (case, expected) = readiness_fixture();
    let root = tempfile::tempdir().unwrap();
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    std::fs::write(
        root.path().join("App.vue"),
        case["files"]["App.vue"].as_str().unwrap(),
    )
    .unwrap();
    let mut t = Transport::new(true);
    initialize(&mut t, root.path(), case["initializationOptions"].clone());
    (root, uri, case, expected, t)
}
#[test]
fn explicit_saves_resolve_pending_and_no_op_predecessors_without_losing_complete_packets() {
    assert_eq!(readiness_events()["saves"]["rejectedVersion"], 0);
    let (_root, uri, case, _, mut t) = setup();
    let preparing = hold(&uri, false);
    open(&t, &uri, &case["files"]["App.vue"], 1);
    t.until(|_| preparing.entered.lock().is_some());
    let state = preparing.entered.lock().as_ref().unwrap().clone();
    let accepted = t.readiness.accepted.lock().get(&uri).unwrap().clone();
    // First save captures the unprepared open. Both frames enter Service.call
    // before the producer is released; rejected input cannot replace authority.
    save(&t, &uri);
    reject(&t, &uri);
    t.until(|t| !Arc::ptr_eq(&accepted, t.readiness.current.lock().get(&uri).unwrap()));
    let tail = hold_phase(&uri, Phase::OpenTail);
    preparing.release.send(()).unwrap();
    t.until(|t| packets(t, &uri).len() == 1 && tail.entered.lock().is_some());
    assert_eq!(packets(&t, &uri), vec![complete(&uri)]);
    let no_op = t.readiness.current.lock().get(&uri).unwrap().clone();
    t.until(|_| no_op.finished.load(Ordering::SeqCst));
    // This save captures that rejected producer and must inherit its resolved
    // accepted source. The original open's diagnostics are still held.
    save(&t, &uri);
    reject(&t, &uri);
    t.until(|t| packets(t, &uri).len() == 2);
    assert_eq!(packets(&t, &uri), vec![complete(&uri), complete(&uri)]);
    assert!(Arc::ptr_eq(
        &accepted,
        t.readiness.accepted.lock().get(&uri).unwrap()
    ));
    assert_eq!(state.documents.version(&uri), Some(1));
    assert_eq!(
        state.documents.text_snapshot(&uri).unwrap().as_str(),
        case["files"]["App.vue"].as_str().unwrap()
    );
    tail.release.send(()).unwrap();
    t.until(|_| accepted.finished.load(Ordering::SeqCst));
}
#[test]
fn old_resolved_save_refuses_same_version_reopen_without_following_its_pending_preparation() {
    let (_root, uri, case, expected, mut t) = setup();
    let old_tail = hold_phase(&uri, Phase::OpenTail);
    open(&t, &uri, &case["files"]["App.vue"], 1);
    t.until(|_| old_tail.entered.lock().is_some());
    let old = t.readiness.accepted.lock().get(&uri).unwrap().clone();
    let saved = hold_phase(&uri, Phase::SaveReady);
    save(&t, &uri);
    t.until(|_| saved.entered.lock().is_some());
    let reopened = hold(&uri, false);
    t.send(json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}}));
    open(&t, &uri, &case["steps"][2]["contentChanges"][0]["text"], 1);
    t.until(|_| reopened.entered.lock().is_some());
    let new = t.readiness.accepted.lock().get(&uri).unwrap().clone();
    assert!(!Arc::ptr_eq(&old, &new));
    saved.release.send(()).unwrap();
    // Completing while the later producer remains held proves no forward
    // readiness edge. A same-socket FIFO marker bounds the absence assertion.
    t.until(|_| saved.finished.load(Ordering::SeqCst));
    let server = t.server.clone();
    t.start(
        async move {
            server
                .client
                .log_message(
                    tower_lsp::lsp_types::MessageType::INFO,
                    "saved-source-refusal-barrier",
                )
                .await;
        }
        .boxed(),
    );
    t.until(|t| {
        t.messages().iter().any(|m| {
            m["method"] == "window/logMessage"
                && m["params"]["message"] == "saved-source-refusal-barrier"
        })
    });
    assert_eq!(packets(&t, &uri), Vec::<Value>::new());
    reopened.release.send(()).unwrap();
    lens(&t, &uri, 90);
    assert_eq!(result(&mut t, 90), expected[1]["result"]);
    t.until(|t| !packets(t, &uri).is_empty());
    assert_eq!(packets(&t, &uri), vec![complete(&uri)]);
    old_tail.release.send(()).unwrap();
    t.until(|_| old.finished.load(Ordering::SeqCst));
}
#[test]
fn moved_live_source_without_ingress_or_authority_keeps_its_explicit_save_packet() {
    let (root, uri, case, _, mut t) = setup();
    let moved = Url::from_file_path(root.path().join("Moved.vue")).unwrap();
    let tail = hold_phase(&uri, Phase::OpenTail);
    open(&t, &uri, &case["files"]["App.vue"], 1);
    t.until(|_| tail.entered.lock().is_some());
    let state = tail.entered.lock().as_ref().unwrap().clone();
    let old = t.readiness.accepted.lock().get(&uri).unwrap().clone();
    assert!(state.rename_document(&uri, moved.clone()));
    let revision = state.documents.get(&moved).unwrap().revision();
    assert!(t.readiness.current.lock().get(&moved).is_none());
    assert!(t.readiness.accepted.lock().get(&moved).is_none());
    save(&t, &moved);
    t.until(|t| !packets(t, &moved).is_empty());
    assert_eq!(packets(&t, &moved), vec![complete(&moved)]);
    assert_eq!(state.documents.get(&moved).unwrap().revision(), revision);
    assert_eq!(
        state.documents.text_snapshot(&moved).unwrap().as_str(),
        case["files"]["App.vue"].as_str().unwrap()
    );
    assert!(t.readiness.current.lock().get(&moved).is_none());
    assert!(t.readiness.accepted.lock().get(&moved).is_none());
    tail.release.send(()).unwrap();
    t.until(|_| old.finished.load(Ordering::SeqCst));
}
