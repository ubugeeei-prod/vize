//! The accepted close keeps its actual guarded restoration continuation.
use super::*;

#[test]
fn duplicate_close_preserves_accepted_closed_owner_through_real_importer_helper() {
    let (case, expected) = readiness_fixture();
    assert_eq!(
        readiness_events()["authority"]["duplicateClosePreservesAcceptedOwner"],
        true
    );
    let root = tempfile::tempdir().unwrap();
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    std::fs::write(
        root.path().join("App.vue"),
        case["files"]["App.vue"].as_str().unwrap(),
    )
    .unwrap();
    let mut t = Transport::new(true);
    initialize(&mut t, root.path(), case["initializationOptions"].clone());
    open(&t, &uri, &case["files"]["App.vue"], 1);
    lens(&t, &uri, 2);
    assert_eq!(result(&mut t, 2), expected[0]["result"]);
    let first = hold_phase(&uri, Phase::CloseTail);
    let close = json!({"jsonrpc":"2.0","method":"textDocument/didClose","params":{"textDocument":{"uri":uri}}});
    t.send(close.clone());
    t.until(|_| first.entered.lock().is_some());
    let owner = t.readiness.accepted.lock().get(&uri).unwrap().clone();
    let state = first.entered.lock().as_ref().unwrap().clone();
    assert_eq!(state.documents.text_snapshot(&uri), None);
    assert!(owner.closed.load(Ordering::Acquire));
    assert!(!owner.finished.load(Ordering::SeqCst));
    t.send(close);
    lens(&t, &uri, 3);
    assert_eq!(result(&mut t, 3), Value::Null);
    t.until(|t| t.readiness.current.lock().get(&uri).is_none());
    assert!(Arc::ptr_eq(
        &owner,
        t.readiness.accepted.lock().get(&uri).unwrap()
    ));
    assert!(!owner.finished.load(Ordering::SeqCst));
    let empties = |t: &Transport| {
        t.messages()
            .into_iter()
            .filter(|m| {
                m["method"] == "textDocument/publishDiagnostics"
                    && m["params"]["uri"] == uri.as_str()
                    && m["params"]["version"].is_null()
            })
            .collect::<Vec<_>>()
    };
    t.until(|t| empties(t).len() == 2);
    let empty = json!({"jsonrpc":"2.0","method":"textDocument/publishDiagnostics","params":{"uri":uri,"diagnostics":[]}});
    assert_eq!(empties(&t), vec![empty.clone(), empty]);
    // Hold inside the actual production helper after its owner refusal check.
    // No dependent backend is started: this proves continuation/authority only.
    let restoring = hold_phase(&uri, Phase::CloseImporters);
    first.release.send(()).unwrap();
    t.until(|_| restoring.entered.lock().is_some());
    assert!(Arc::ptr_eq(
        &owner,
        t.readiness.accepted.lock().get(&uri).unwrap()
    ));
    assert!(!owner.finished.load(Ordering::SeqCst));
    restoring.release.send(()).unwrap();
    t.until(|_| owner.finished.load(Ordering::SeqCst));
    assert!(t.readiness.accepted.lock().get(&uri).is_none());
    open(&t, &uri, &case["steps"][2]["contentChanges"][0]["text"], 1);
    lens(&t, &uri, 4);
    assert_eq!(result(&mut t, 4), expected[1]["result"]);
    assert!(!Arc::ptr_eq(
        &owner,
        t.readiness.accepted.lock().get(&uri).unwrap()
    ));
}
