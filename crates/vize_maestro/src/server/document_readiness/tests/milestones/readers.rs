//! Complete historical responses and native cancellation at the reader boundary.
use super::*;

fn request(t: &Transport, id: i64, method: &str, params: Value) {
    t.send(json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}));
}
#[cfg(feature = "glyph")]
fn historical_6276() -> (Value, Value) {
    (serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/lsp-history/incremental-unicode-separators-6276/case.json"))).unwrap(),
     serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../tests/_fixtures/differential/lsp-history/incremental-unicode-separators-6276/expected.json"))).unwrap())
}
#[test]
#[cfg(feature = "glyph")]
fn held_preparation_preserves_original_6276_whole_formatting_and_folding_packets() {
    let (case, expected) = historical_6276();
    assert_eq!(
        readiness_events()["readers"]["historicalSource"],
        case["id"]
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
    let held = hold(&uri, false);
    open(&t, &uri, &case["files"]["App.vue"], 1);
    t.until(|_| held.entered.lock().is_some());
    for step in case["steps"].as_array().unwrap().iter().skip(1).take(3) {
        t.send(json!({"jsonrpc":"2.0","method":"textDocument/didChange","params":{
            "textDocument":{"uri":uri,"version":step["version"]},"contentChanges":step["contentChanges"]
        }}));
    }
    request(
        &t,
        10,
        "textDocument/formatting",
        json!({"textDocument":{"uri":uri},"options":case["steps"][4]["params"]["options"]}),
    );
    request(
        &t,
        11,
        "textDocument/foldingRange",
        json!({"textDocument":{"uri":uri}}),
    );
    t.until(|_| true);
    assert_eq!(t.response(10), None);
    assert_eq!(t.response(11), None);
    held.release.send(()).unwrap();
    assert_eq!(result(&mut t, 10), expected[0]["result"]);
    assert_eq!(result(&mut t, 11), expected[1]["result"]);
}

#[test]
fn all_three_formatter_waits_cancel_in_four_slots_while_unrelated_source_progresses() {
    let (case, _) = readiness_fixture();
    let events = readiness_events();
    let root = tempfile::tempdir().unwrap();
    let uri = Url::from_file_path(root.path().join("App.vue")).unwrap();
    std::fs::write(
        root.path().join("App.vue"),
        case["files"]["App.vue"].as_str().unwrap(),
    )
    .unwrap();
    let other = Url::from_file_path(root.path().join("Warm.vue")).unwrap();
    let mut t = Transport::new(true);
    t.phase("initialize", 0);
    initialize(&mut t, root.path(), case["initializationOptions"].clone());
    t.phase("warm source reply", 0);
    open(&t, &other, &Value::String("<template/>\n".into()), 1);
    lens(&t, &other, 2);
    assert_eq!(result(&mut t, 2), Value::Null);
    t.phase(
        "cold source admission held",
        t.readiness.reads.load(Ordering::SeqCst),
    );
    let held = hold(&uri, false);
    open(&t, &uri, &case["files"]["App.vue"], 1);
    t.until(|_| held.entered.lock().is_some());
    let before = t.readiness.reads.load(Ordering::SeqCst);
    t.phase("three formatter wait entries", before);
    let methods = events["readers"]["formatters"].as_array().unwrap();
    assert_eq!(methods.len(), 3);
    for (index, method) in methods.iter().enumerate() {
        request(
            &t,
            20 + index as i64,
            method.as_str().unwrap(),
            json!({"textDocument":{"uri":uri},
            "options":{"tabSize":2,"insertSpaces":true},"range":{"start":{"line":0,"character":0},"end":{"line":1,"character":0}},
            "position":{"line":0,"character":1},"ch":"\n"}),
        );
    }
    t.until(|t| t.readiness.reads.load(Ordering::SeqCst) >= before + 3);
    t.phase("three cancellation responses", before);
    for id in 20..23 {
        assert_eq!(t.response(id), None);
        t.send(json!({"jsonrpc":"2.0","method":"$/cancelRequest","params":{"id":id}}));
    }
    t.until(|t| (20..23).all(|id| t.response(id).is_some()));
    for id in 20..23 {
        assert_eq!(
            t.response(id).unwrap()["error"]["code"],
            events["cancelledCode"]
        );
    }
    t.phase("unrelated warm source reply while cold source held", before);
    lens(&t, &other, 30);
    assert_eq!(result(&mut t, 30), Value::Null);
    held.release.send(()).unwrap();
}

#[test]
fn workspace_predecessor_vector_never_waits_for_a_later_unpolled_writer() {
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
    let tail = hold_phase(&uri, Phase::OpenTail);
    open(&t, &uri, &case["files"]["App.vue"], 1);
    t.until(|_| tail.entered.lock().is_some());
    // The held prepared tail is slot1. These3 readers precede a queued writer.
    let events = readiness_events();
    let methods = events["readers"]["workspaceMethods"].as_array().unwrap();
    assert_eq!(methods.len(), 2);
    request(
        &t,
        40,
        methods[0].as_str().unwrap(),
        json!({"query":"total"}),
    );
    request(
        &t,
        41,
        "textDocument/formatting",
        json!({"textDocument":{"uri":uri},"options":{"tabSize":2,"insertSpaces":true}}),
    );
    request(&t, 42, methods[1].as_str().unwrap(), json!({"files":[]}));
    change(&t, &uri, &case);
    t.until(|t| (40..43).all(|id| t.response(id).is_some()));
    for id in 40..43 {
        assert_eq!(t.response(id).unwrap()["error"]["code"], -32801);
    }
    lens(&t, &uri, 43);
    assert_eq!(result(&mut t, 43), expected[1]["result"]);
    tail.release.send(()).unwrap();
}
