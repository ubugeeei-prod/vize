use super::JsxCodeActionService;
use crate::server::ServerState;
use std::sync::Arc;
use tower_lsp::lsp_types::{Position, Range, TextDocumentContentChangeEvent, Url};

const ORIGINAL: &str = "const C = () => <div    class=\"a\">x</div>;\n";
const CHANGED: &str = "\n  const C = () => <div    class=\"a\">x</div>;\n";
const REOPENED: &str = "\n\n    const C = () => <div    class=\"a\">x</div>;\n";
const UNICODE: &str = "// 雪🌸\r\nconst C = () => <div title=\"雪🌸\"    class=\"a\">x</div>;\r\n";

fn range(line: u32, start: u32, end: u32) -> Range {
    Range::new(Position::new(line, start), Position::new(line, end))
}

fn snapshot(state: &ServerState, uri: &Url) -> (Arc<String>, u64, i32) {
    let document = state.documents.get(uri).unwrap();
    (
        document.text_snapshot(),
        document.revision(),
        document.version,
    )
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
fn authored_jsx_fixes_preserve_complete_legacy_and_versioned_utf16_packets() {
    for (source, line, start) in [(ORIGINAL, 0, 20), (UNICODE, 1, 32)] {
        for path in ["file:///Original.jsx", "file:///Original.tsx"] {
            let state = ServerState::new();
            let uri = Url::parse(path).unwrap();
            state
                .documents
                .open(uri.clone(), source.into(), 7, "typescriptreact".into());
            let (content, revision, version) = snapshot(&state, &uri);
            let requested = range(line, start, start + 4);
            let legacy = JsxCodeActionService::code_actions(&content, &uri, requested);
            let actual = JsxCodeActionService::code_actions_for_snapshot(
                &state, &content, &uri, requested, revision, version,
            );
            assert_eq!(
                serde_json::to_value(legacy).unwrap(),
                expected(&uri, line, start, None)
            );
            assert_eq!(
                serde_json::to_value(actual).unwrap(),
                expected(&uri, line, start, Some(7))
            );
            assert_eq!(state.documents.text(&uri).unwrap(), source);
        }
    }
}

#[test]
fn changed_and_reopened_jsx_snapshots_refuse_old_edits_and_publish_fresh_full_packets() {
    let state = ServerState::new();
    let uri = Url::parse("file:///Changed.tsx").unwrap();
    state
        .documents
        .open(uri.clone(), ORIGINAL.into(), 7, "typescriptreact".into());
    let (old, revision, version) = snapshot(&state, &uri);
    assert!(state.documents.apply_changes(
        &uri,
        vec![TextDocumentContentChangeEvent {
            range: None,
            range_length: None,
            text: CHANGED.into(),
        }],
        8
    ));
    assert!(
        JsxCodeActionService::code_actions_for_snapshot(
            &state,
            &old,
            &uri,
            range(0, 20, 24),
            revision,
            version,
        )
        .is_empty()
    );
    let (changed, next_revision, next_version) = snapshot(&state, &uri);
    let fresh = JsxCodeActionService::code_actions_for_snapshot(
        &state,
        &changed,
        &uri,
        range(1, 22, 26),
        next_revision,
        next_version,
    );
    assert_eq!(
        serde_json::to_value(fresh).unwrap(),
        expected(&uri, 1, 22, Some(8))
    );
    state.documents.close(&uri);
    assert!(
        JsxCodeActionService::code_actions_for_snapshot(
            &state,
            &changed,
            &uri,
            range(1, 22, 26),
            next_revision,
            next_version,
        )
        .is_empty()
    );
    state
        .documents
        .open(uri.clone(), REOPENED.into(), 1, "typescriptreact".into());
    let (reopened, reopened_revision, reopened_version) = snapshot(&state, &uri);
    assert_ne!(reopened_revision, revision);
    assert_ne!(reopened_revision, next_revision);
    assert!(
        JsxCodeActionService::code_actions_for_snapshot(
            &state,
            &old,
            &uri,
            range(0, 20, 24),
            revision,
            1,
        )
        .is_empty()
    );
    let fresh = JsxCodeActionService::code_actions_for_snapshot(
        &state,
        &reopened,
        &uri,
        range(2, 24, 28),
        reopened_revision,
        reopened_version,
    );
    assert_eq!(
        serde_json::to_value(fresh).unwrap(),
        expected(&uri, 2, 24, Some(1))
    );
    assert_eq!(state.documents.text(&uri).unwrap(), REOPENED);
}

#[test]
fn copied_jsx_buffers_foreign_documents_and_forged_versions_cannot_publish() {
    let state = ServerState::new();
    let uri = Url::parse("file:///Owned.tsx").unwrap();
    let foreign = Url::parse("file:///Foreign.tsx").unwrap();
    for uri in [&uri, &foreign] {
        state
            .documents
            .open(uri.clone(), ORIGINAL.into(), 7, "typescriptreact".into());
    }
    let (content, revision, version) = snapshot(&state, &uri);
    let copy = content.to_string();
    assert_eq!(copy, content.as_str());
    assert_ne!(copy.as_ptr(), content.as_ptr());
    let (_, foreign_revision, _) = snapshot(&state, &foreign);
    for (source, target, revision, version) in [
        (copy.as_str(), &uri, revision, version),
        (content.as_str(), &foreign, revision, version),
        (content.as_str(), &uri, foreign_revision, version),
        (content.as_str(), &uri, revision, version + 1),
    ] {
        assert!(
            JsxCodeActionService::code_actions_for_snapshot(
                &state,
                source,
                target,
                range(0, 20, 24),
                revision,
                version,
            )
            .is_empty()
        );
    }
    let actual = JsxCodeActionService::code_actions_for_snapshot(
        &state,
        &content,
        &uri,
        range(0, 20, 24),
        revision,
        version,
    );
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        expected(&uri, 0, 20, Some(7))
    );
}

#[test]
fn real_jsx_quote_fix_preserves_both_authored_edits_in_the_complete_action() {
    const SOURCE: &str = "// 雪🌸\r\nconst C = () => <div class='a'>x</div>;\r\n";
    for path in ["file:///Quotes.jsx", "file:///Quotes.tsx"] {
        let state = ServerState::new();
        let uri = Url::parse(path).unwrap();
        state
            .documents
            .open(uri.clone(), SOURCE.into(), 5, "typescriptreact".into());
        let (content, revision, version) = snapshot(&state, &uri);
        let requested = range(1, 27, 30);
        let edits = serde_json::json!([
            {"range":{"start":{"line":1,"character":27},"end":{"line":1,"character":28}},"newText":"\""},
            {"range":{"start":{"line":1,"character":29},"end":{"line":1,"character":30}},"newText":"\""}
        ]);
        let expected = |edit| {
            serde_json::json!([{
                "title":"Fix: Use double quotes","kind":"quickfix","isPreferred":true,"edit":edit
            }])
        };
        let legacy = JsxCodeActionService::code_actions(&content, &uri, requested);
        assert_eq!(
            serde_json::to_value(legacy).unwrap(),
            expected(serde_json::json!({
                "changes":{(uri.as_str()):edits}
            }))
        );
        let actual = JsxCodeActionService::code_actions_for_snapshot(
            &state, &content, &uri, requested, revision, version,
        );
        assert_eq!(
            serde_json::to_value(actual).unwrap(),
            expected(serde_json::json!({
                "documentChanges":[{"textDocument":{"uri":uri,"version":5},"edits":edits}]
            }))
        );
        assert_eq!(state.documents.text(&uri).unwrap(), SOURCE);
    }
}
