//! Requests that overtake the notification still preparing their document.
//!
//! didOpen and didChange store the text, then wait for the project
//! configuration before they produce the document's facts. A request polled in
//! that window has the current text and no facts.

use super::*;
use serde_json::json;
use tower_lsp::lsp_types::{DocumentHighlightParams, TextDocumentContentChangeEvent};
use vize_incremental::DescriptorStats;

const SOURCE: &str = "<script setup>\nconst count = 0\nconst label = 'x'\n</script>\n<template>{{ count }} {{ count }} {{ label }}</template>\n";
const EDITED: &str =
    "<script setup>\n\nconst label = 'x'\n</script>\n<template>{{ label }}</template>\n";
/// Checker production refuses facts for a conditional script program.
const REFUSED: &str =
    "<script setup>const id = 1; if(true){use(id)}</script><template>{{ id }}</template>";

fn service() -> tower_lsp::LspService<MaestroServer> {
    service_with_options(options(&[("codeLens", true), ("references", true)]))
}

/// The state didOpen leaves while its configuration is pending.
fn store(server: &MaestroServer, uri: &Url, source: &str) {
    (server.state.documents).open(uri.clone(), source.to_string(), 1, "vue".to_string());
    server.state.documents.await_production(uri);
}

/// The state didChange leaves while its configuration is pending.
fn change(server: &MaestroServer, uri: &Url, version: i32, text: &str) {
    let edit = TextDocumentContentChangeEvent {
        range: None,
        range_length: None,
        text: text.to_string(),
    };
    assert!((server.state.documents).apply_changes(uri, vec![edit], version));
    server.state.documents.await_production(uri);
}

fn lenses(server: &MaestroServer, uri: &Url) -> serde_json::Value {
    let response = futures::executor::block_on(server.code_lens(code_lens_params(uri)));
    json!(response.unwrap().map(|lenses| {
        lenses
            .into_iter()
            .map(|lens| json!([lens.range.start.line, lens.command.unwrap().title]))
            .collect::<Vec<_>>()
    }))
}

fn highlights(server: &MaestroServer, uri: &Url, line: u32, character: u32) -> serde_json::Value {
    let mut position = text_pos(uri);
    position.position = Position::new(line, character);
    let response =
        futures::executor::block_on(server.document_highlight(DocumentHighlightParams {
            text_document_position_params: position,
            work_done_progress_params: Default::default(),
            partial_result_params: Default::default(),
        }));
    json!(response.unwrap().map(|items| {
        items
            .into_iter()
            .map(|item| json!([item.range.start.line, item.range.start.character]))
            .collect::<Vec<_>>()
    }))
}

fn parses(server: &MaestroServer) -> (u32, u32) {
    let DescriptorStats { lookups, parses } = server.state.resident.take_stats();
    (lookups, parses)
}

#[test]
fn code_lenses_overtaking_an_open_or_an_edit_answer_the_current_text() {
    let service = service();
    let server = service.inner();
    let uri = uri("Overtaken.vue");
    store(server, &uri, SOURCE);
    let opened = json!([
        [1, "2 template/style references"],
        [2, "1 template/style reference"]
    ]);
    assert_eq!(lenses(server, &uri), opened);
    // The notification then produces the same document again.
    server.state.update_virtual_docs(&uri, SOURCE);
    assert_eq!(lenses(server, &uri), opened);
    change(server, &uri, 2, EDITED);
    assert_eq!(
        lenses(server, &uri),
        json!([[2, "1 template/style reference"]])
    );
}

#[test]
fn highlights_overtaking_an_open_or_an_edit_answer_the_current_text() {
    let service = service();
    let server = service.inner();
    let uri = uri("Overtaken.vue");
    store(server, &uri, SOURCE);
    assert_eq!(
        highlights(server, &uri, 1, 7),
        json!([[1, 6], [4, 13], [4, 25]])
    );
    change(server, &uri, 2, EDITED);
    assert_eq!(highlights(server, &uri, 2, 7), json!([[2, 6], [4, 13]]));
}

#[test]
fn a_prepared_document_is_never_produced_again_by_a_request() {
    let service = service();
    let server = service.inner();
    for (name, source) in [
        ("Ready.vue", SOURCE),
        ("Refused.vue", REFUSED),
        ("Broken.vue", "<template><p>broken</p>"),
        ("NoLens.vue", "<template><p>text</p></template>"),
    ] {
        let uri = uri(name);
        open_vue(server, &uri, source);
        parses(server);
        let documents = server.state.get_virtual_docs(&uri);
        for _ in 0..3 {
            let _lenses = lenses(server, &uri);
        }
        assert_eq!(parses(server), (0, 0), "{name}");
        // A highlight context reads the memoized descriptor once per request.
        for _ in 0..3 {
            let _highlights = highlights(server, &uri, 0, 0);
        }
        assert_eq!(parses(server), (3, 0), "{name}");
        let after = server.state.get_virtual_docs(&uri);
        assert_eq!(
            documents.as_deref().map(std::ptr::from_ref),
            after.as_deref().map(std::ptr::from_ref),
            "{name}"
        );
    }
    // An overtaken revision without facts is produced once, not per request.
    let uri = uri("Late.vue");
    store(server, &uri, REFUSED);
    assert_eq!(lenses(server, &uri), json!(null));
    assert_eq!(parses(server), (1, 1));
    assert_eq!(lenses(server, &uri), json!(null));
    assert_eq!(parses(server), (0, 0));
    assert_eq!(highlights(server, &uri, 0, 0), json!(null));
    assert_eq!(parses(server), (1, 0));
}

#[test]
fn a_closed_document_is_not_produced() {
    let service = service();
    let server = service.inner();
    let uri = uri("Closed.vue");
    store(server, &uri, SOURCE);
    server.state.close_document(&uri);
    assert_eq!(lenses(server, &uri), json!(null));
    assert!(!server.state.prepare_virtual_docs(&uri));
    assert_eq!(parses(server), (0, 0));
}

const RENAMED: &str = "<script setup lang=\"ts\">\nconst title = 'x'\nconst copy = title + 'title'\n</script>\n<template><p :title=\"title\" title=\"literal\" /></template>\n";

fn rename(server: &MaestroServer, uri: &Url) -> serde_json::Value {
    let mut params = rename_params(uri);
    params.text_document_position.position = Position::new(1, 8);
    params.new_name = "heading".to_string();
    json!(futures::executor::block_on(server.rename(params)).unwrap())
}

#[test]
fn a_rename_overtaking_an_open_keeps_its_edits() {
    let ready = service();
    let uri = uri("Rename.vue");
    open_vue(ready.inner(), &uri, RENAMED);
    let expected = rename(ready.inner(), &uri);
    assert_eq!(
        expected["changes"][uri.as_str()].as_array().map(Vec::len),
        Some(3)
    );
    let overtaken = service();
    store(overtaken.inner(), &uri, RENAMED);
    assert_eq!(rename(overtaken.inner(), &uri), expected);
}

/// The notifications themselves still produce each revision exactly once.
#[test]
fn open_and_change_notifications_produce_their_revision_once() {
    let service = service();
    let server = service.inner();
    let uri = uri("Notified.vue");
    futures::executor::block_on(
        server.did_open(tower_lsp::lsp_types::DidOpenTextDocumentParams {
            text_document: tower_lsp::lsp_types::TextDocumentItem {
                uri: uri.clone(),
                language_id: "vue".to_string(),
                version: 1,
                text: SOURCE.to_string(),
            },
        }),
    );
    assert_eq!(parses(server), (1, 1));
    futures::executor::block_on(server.did_change(
        tower_lsp::lsp_types::DidChangeTextDocumentParams {
            text_document: tower_lsp::lsp_types::VersionedTextDocumentIdentifier {
                uri: uri.clone(),
                version: 2,
            },
            content_changes: vec![TextDocumentContentChangeEvent {
                range: None,
                range_length: None,
                text: EDITED.to_string(),
            }],
        },
    ));
    assert_eq!(parses(server), (1, 1));
    assert_eq!(
        lenses(server, &uri),
        json!([[2, "1 template/style reference"]])
    );
    assert_eq!(parses(server), (0, 0));
}
