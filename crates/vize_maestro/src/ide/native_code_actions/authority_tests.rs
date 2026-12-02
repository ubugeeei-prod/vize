//! Full source-authored packet controls; these do not start a TypeScript runtime.

use super::*;
use crate::{ide::DiagnosticService, server::ServerState};
use std::{collections::HashMap, sync::Arc};
use tower_lsp::lsp_types::{TextDocumentContentChangeEvent, Url};

const LF: &str = "<script setup lang=\"ts\">\nconst icon = '🌸'; const value = 1;\n</script>\n";
const CR: &str = "<script setup lang=\"ts\">\rconst icon = '🌸'; const value = 1;\r</script>\r";
const CRLF: &str =
    "<script setup lang=\"ts\">\r\nconst icon = '🌸'; const value = 1;\r\n</script>\r\n";
const CHANGED: &str =
    "\n<script setup lang=\"ts\">\n  const icon = '🌸'; const value = 1;\n</script>\n";
const REOPENED: &str = "\r\n\r\n<script setup lang=\"ts\">\r\n    const icon = '🌸'; const value = 1;\r\n</script>\r\n";

fn stamp(ctx: &IdeContext<'_>) -> LintEditStamp {
    let document = ctx.state.documents.get(ctx.uri).unwrap();
    LintEditStamp {
        revision: document.revision(),
        version: document.version,
    }
}

fn document(ctx: &IdeContext<'_>) -> corsa_support::CanonicalVirtualDocument {
    corsa_support::CanonicalVirtualDocument {
        source_uri: ctx.uri.clone(),
        request_uri: "file:///workspace/Native.vue.ts".into(),
        virtual_result: DiagnosticService::generate_virtual_ts(ctx.uri, &ctx.content, false, false)
            .unwrap(),
        dependencies: Vec::new(),
        materialized_sources: Vec::new(),
        session_project_roots: Vec::new(),
        source_catalogs: Vec::new(),
    }
}

fn backend_action(document: &corsa_support::CanonicalVirtualDocument) -> CodeAction {
    let generated = &document.virtual_result.code;
    let offset = generated.find("value = 1").unwrap();
    let (line, column) = crate::ide::offset_to_position(generated, offset);
    CodeAction {
        title: "Rename binding".into(),
        kind: Some(CodeActionKind::QUICKFIX),
        is_preferred: Some(true),
        edit: Some(WorkspaceEdit {
            changes: Some(HashMap::from([(
                Url::parse(&document.request_uri).unwrap(),
                vec![TextEdit {
                    range: Range::new(Position::new(line, column), Position::new(line, column + 5)),
                    new_text: "renamed".into(),
                }],
            )])),
            ..Default::default()
        }),
        data: Some(serde_json::json!({"backend":"opaque"})),
        ..Default::default()
    }
}

fn expected(uri: &Url, line: u32, column: u32, version: i32) -> serde_json::Value {
    serde_json::json!({
        "title":"Rename binding","kind":"quickfix","isPreferred":true,
        "edit":{"documentChanges":[{"textDocument":{"uri":uri,"version":version},"edits":[{
            "range":{"start":{"line":line,"character":column},"end":{"line":line,"character":column+5}},
            "newText":"renamed"
        }]}]}
    })
}

#[test]
fn native_byte_spans_keep_complete_lf_cr_crlf_and_supplementary_unicode_packets() {
    for source in [LF, CR, CRLF] {
        let state = ServerState::new();
        let uri = Url::parse("file:///workspace/Native.vue").unwrap();
        state
            .documents
            .open(uri.clone(), source.into(), 7, "vue".into());
        let ctx = IdeContext::new(&state, &uri, 0).unwrap();
        let document = document(&ctx);
        let actual = super::map_action(
            &ctx,
            &document,
            stamp(&ctx),
            &[CodeActionKind::QUICKFIX],
            backend_action(&document),
        )
        .unwrap();
        assert_eq!(
            serde_json::to_value(actual).unwrap(),
            expected(&uri, 1, 25, 7)
        );
        assert_eq!(state.documents.text(&uri).unwrap(), source);
    }
}

#[test]
fn native_old_stamps_refuse_changed_closed_and_reopened_documents_with_fresh_packet_twins() {
    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/Native.vue").unwrap();
    state
        .documents
        .open(uri.clone(), LF.into(), 7, "vue".into());
    let old = IdeContext::new(&state, &uri, 0).unwrap();
    let old_stamp = stamp(&old);
    let old_document = document(&old);
    let publish_old = || {
        super::map_action(
            &old,
            &old_document,
            old_stamp,
            &[CodeActionKind::QUICKFIX],
            backend_action(&old_document),
        )
    };
    assert!(publish_old().is_some());
    assert!(state.documents.apply_changes(
        &uri,
        vec![TextDocumentContentChangeEvent {
            range: None,
            range_length: None,
            text: CHANGED.into()
        }],
        8
    ));
    assert!(publish_old().is_none());
    let fresh = IdeContext::new(&state, &uri, 0).unwrap();
    let fresh_document = document(&fresh);
    let actual = super::map_action(
        &fresh,
        &fresh_document,
        stamp(&fresh),
        &[CodeActionKind::QUICKFIX],
        backend_action(&fresh_document),
    )
    .unwrap();
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        expected(&uri, 2, 27, 8)
    );
    state.documents.close(&uri);
    assert!(publish_old().is_none());
    state
        .documents
        .open(uri.clone(), REOPENED.into(), 1, "vue".into());
    assert!(publish_old().is_none());
    let reopened = IdeContext::new(&state, &uri, 0).unwrap();
    assert_ne!(stamp(&reopened).revision, old_stamp.revision);
    let reopened_document = document(&reopened);
    let actual = super::map_action(
        &reopened,
        &reopened_document,
        stamp(&reopened),
        &[CodeActionKind::QUICKFIX],
        backend_action(&reopened_document),
    )
    .unwrap();
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        expected(&uri, 3, 29, 1)
    );
}

#[test]
fn native_copied_source_and_forged_client_versions_cannot_publish_equal_text_edits() {
    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/Native.vue").unwrap();
    state
        .documents
        .open(uri.clone(), CRLF.into(), 7, "vue".into());
    let ctx = IdeContext::new(&state, &uri, 0).unwrap();
    let captured = stamp(&ctx);
    let document = document(&ctx);
    let copied = IdeContext::with_content(&state, &uri, 0, Arc::new(ctx.content.to_string()));
    assert_eq!(copied.content.as_str(), ctx.content.as_str());
    assert_ne!(copied.content.as_ptr(), ctx.content.as_ptr());
    assert!(
        super::map_action(
            &copied,
            &document,
            captured,
            &[CodeActionKind::QUICKFIX],
            backend_action(&document)
        )
        .is_none()
    );
    assert!(
        super::map_action(
            &ctx,
            &document,
            LintEditStamp {
                version: 8,
                ..captured
            },
            &[CodeActionKind::QUICKFIX],
            backend_action(&document)
        )
        .is_none()
    );
    let actual = super::map_action(
        &ctx,
        &document,
        captured,
        &[CodeActionKind::QUICKFIX],
        backend_action(&document),
    )
    .unwrap();
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        expected(&uri, 1, 25, 7)
    );
}

#[test]
fn native_owned_replacement_buffers_survive_shared_validation_and_full_packet_transfer() {
    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/Native.vue").unwrap();
    state
        .documents
        .open(uri.clone(), CRLF.into(), 7, "vue".into());
    let ctx = IdeContext::new(&state, &uri, 0).unwrap();
    let start = u32::try_from(CRLF.find("value = 1").unwrap()).unwrap();
    for text in [
        "renamed",
        "a replacement longer than the inline string capacity",
    ] {
        let buffer = text.to_string();
        let original_pointer = buffer.as_ptr();
        let edit = AuthoredEdit {
            start,
            end: start + 5,
            new_text: vize_l0::String::from_string_buffer(buffer),
        };
        let actual = workspace_edit_with_lsp_coordinates(&ctx, stamp(&ctx), vec![edit]).unwrap();
        let Some(DocumentChanges::Edits(documents)) = &actual.document_changes else {
            panic!("versioned packet")
        };
        let OneOf::Left(edit) = &documents.first().unwrap().edits.first().unwrap() else {
            panic!("plain text edit")
        };
        // Buffer reuse is an ownership-transfer control, not source authority.
        assert_eq!(edit.new_text.as_ptr(), original_pointer);
        assert_eq!(
            serde_json::to_value(actual).unwrap(),
            serde_json::json!({"documentChanges":[{
                "textDocument":{"uri":uri,"version":7},"edits":[{
                    "range":{"start":{"line":1,"character":25},"end":{"line":1,"character":30}},"newText":text
                }]
            }]})
        );
    }
}
