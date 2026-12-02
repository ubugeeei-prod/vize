use super::*;
use crate::server::ServerState;
use tower_lsp::lsp_types::{DocumentChanges, OneOf, TextDocumentContentChangeEvent, Url};

const SOURCE: &str = "<script setup>\r\n// 雪🌸\r\n  debugger;\r\n</script>";

fn fixture() -> (ServerState, Url, ScriptLint, Range) {
    let state = ServerState::new();
    let uri = Url::parse("file:///ScriptSuppression.vue").unwrap();
    state
        .documents
        .open(uri.clone(), SOURCE.into(), 7, "vue".into());
    let start = SOURCE.find("debugger").unwrap() as u32;
    let lint = ScriptLint {
        result: vize_patina::LintResult {
            filename: "ScriptSuppression.vue".into(),
            diagnostics: vec![vize_patina::LintDiagnostic::warn(
                "script/no-debugger",
                "debugger",
                start,
                start + 8,
            )],
            error_count: 0,
            warning_count: 1,
        },
    };
    (
        state,
        uri,
        lint,
        Range::new(Position::new(2, 2), Position::new(2, 10)),
    )
}

fn stamp(state: &ServerState, uri: &Url) -> super::super::versioned_lint_edits::LintEditStamp {
    let document = state.documents.get(uri).unwrap();
    super::super::versioned_lint_edits::LintEditStamp {
        revision: document.revision(),
        version: document.version,
    }
}

#[test]
fn supported_clients_get_versioned_crlf_script_suppression_edits() {
    let (state, uri, lint, range) = fixture();
    let ctx = IdeContext::new(&state, &uri, SOURCE.find("debugger").unwrap()).unwrap();
    let actions = CodeActionService::collect_script_suppress(
        &ctx,
        range,
        &lint,
        &[],
        Some(stamp(&state, &uri)),
    );
    let [CodeActionOrCommand::CodeAction(action)] = actions.as_slice() else {
        panic!("expected one script suppression: {actions:?}");
    };
    let workspace = action.edit.as_ref().unwrap();
    assert!(workspace.changes.is_none());
    let Some(DocumentChanges::Edits(edits)) = &workspace.document_changes else {
        panic!("missing versioned document edit");
    };
    assert_eq!(edits.len(), 1);
    assert_eq!(edits[0].text_document.uri, uri);
    assert_eq!(edits[0].text_document.version, Some(7));
    let [OneOf::Left(edit)] = edits[0].edits.as_slice() else {
        panic!("expected one authored edit");
    };
    assert_eq!(
        edit.range,
        Range::new(Position::new(2, 0), Position::new(2, 0))
    );
    assert_eq!(
        edit.new_text,
        "  // eslint-disable-next-line script/no-debugger\r\n"
    );
    assert_eq!(state.documents.text(&uri).unwrap(), SOURCE);
}

#[test]
fn clients_without_document_change_support_keep_the_existing_edit_shape() {
    let (state, uri, lint, range) = fixture();
    let ctx = IdeContext::new(&state, &uri, SOURCE.find("debugger").unwrap()).unwrap();
    let actions = CodeActionService::collect_script_suppress(&ctx, range, &lint, &[], None);
    let [CodeActionOrCommand::CodeAction(action)] = actions.as_slice() else {
        panic!("expected one script suppression: {actions:?}");
    };
    let workspace = action.edit.as_ref().unwrap();
    assert!(workspace.document_changes.is_none());
    let edit = &workspace.changes.as_ref().unwrap()[&uri][0];
    assert_eq!(
        edit.range,
        Range::new(Position::new(2, 0), Position::new(2, 0))
    );
    assert_eq!(
        edit.new_text,
        "  // eslint-disable-next-line script/no-debugger\r\n"
    );
}

#[test]
fn stale_versions_closed_and_reopened_snapshots_refuse_script_suppressions() {
    let (state, uri, lint, range) = fixture();
    let ctx = IdeContext::new(&state, &uri, SOURCE.find("debugger").unwrap()).unwrap();
    let captured = stamp(&state, &uri);
    assert!(state.documents.apply_changes(
        &uri,
        vec![TextDocumentContentChangeEvent {
            range: None,
            range_length: None,
            text: SOURCE.into(),
        }],
        8
    ));
    assert!(
        CodeActionService::collect_script_suppress(&ctx, range, &lint, &[], Some(captured))
            .is_empty()
    );
    state.documents.close(&uri);
    state
        .documents
        .open(uri.clone(), SOURCE.into(), 7, "vue".into());
    assert_ne!(stamp(&state, &uri).revision, captured.revision);
    assert!(
        CodeActionService::collect_script_suppress(&ctx, range, &lint, &[], Some(captured))
            .is_empty()
    );
    state.documents.close(&uri);
    assert!(
        CodeActionService::collect_script_suppress(&ctx, range, &lint, &[], Some(captured))
            .is_empty()
    );
}
