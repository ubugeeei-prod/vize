use std::sync::Arc;
use tower_lsp::lsp_types::{TextDocumentContentChangeEvent, Url};

use crate::server::ServerState;
use crate::virtual_code::VirtualDocuments;

const ART: &str = "<script setup lang=\"ts\">\nconst shared = 'outer'\nconst rows = [shared]\nfunction echo(shared: string) { return shared }\n</script>\n<art title=\"Scope\" component=\"./Child.vue\">\n<variant name=\"First\" default><p>🧭{{ shared }}</p><i v-for=\"shared in rows\">{{ shared }}</i></variant>\n<variant name=\"Second\"><section>{{ shared }}</section><Child v-slot=\"{ shared }\">{{ shared }}</Child></variant>\n<variant name=\"Third\"><footer>{{ shared }}</footer></variant>\n</art>\n";
const SFC: &str = "<script setup lang=\"ts\">\nconst shared = 'outer'\n</script>\n<template><main>{{ shared }}</main><footer>{{ shared }}</footer></template>\n";

fn open(state: &ServerState, uri: &Url, source: &str) -> Arc<VirtualDocuments> {
    state
        .documents
        .open(uri.clone(), source.into(), 1, "vue".into());
    state.update_virtual_docs(uri, source);
    state.get_virtual_docs(uri).unwrap()
}

/// The notification has stored the new source but awaits project admission.
fn pending_edit(state: &ServerState, uri: &Url, source: &str) {
    assert!(state.documents.apply_changes(
        uri,
        vec![TextDocumentContentChangeEvent {
            range: None,
            range_length: None,
            text: source.into(),
        }],
        2,
    ));
    state.documents.await_production(uri);
}

#[test]
fn a_warm_projection_overtaken_by_an_edit_uses_the_whole_current_source() {
    for (name, original) in [("Shared.art.vue", ART), ("Shared.vue", SFC)] {
        for newline in ["\n", "\r\n"] {
            let state = ServerState::new();
            let uri = Url::parse(&vize_l0::cstr!("file:///{name}")).unwrap();
            let original = original.replace('\n', newline);
            let previous = open(&state, &uri, &original);
            let edited = original
                .replace(
                    "<art title=",
                    &vize_l0::cstr!("<!-- edited Ω🧭 -->{newline}<art title="),
                )
                .replace(
                    "<main>",
                    &vize_l0::cstr!("<!-- edited Ω🧭 -->{newline}<main>"),
                )
                .replace("<footer>{{ shared }}</footer>", "<footer>removed</footer>");
            pending_edit(&state, &uri, &edited);

            let independent = ServerState::new();
            let expected = open(&independent, &uri, &edited);
            let actual = state.get_virtual_docs(&uri).unwrap();
            assert!(!Arc::ptr_eq(&previous, &actual));
            assert_eq!(
                vize_l0::cstr!("{actual:#?}"),
                vize_l0::cstr!("{expected:#?}")
            );

            state.resident.take_stats();
            for _ in 0..64 {
                assert!(Arc::ptr_eq(&actual, &state.get_virtual_docs(&uri).unwrap()));
            }
            let stats = state.resident.take_stats();
            assert_eq!((stats.lookups, stats.parses), (0, 0), "warm source: {name}");
        }
    }
}

#[test]
fn another_project_consuming_the_pending_claim_cannot_authorize_old_facts() {
    let state = ServerState::new();
    let mut project = ServerState::new();
    project.documents = state.documents.clone();
    let uri = Url::parse("file:///Shared.art.vue").unwrap();
    let previous = open(&state, &uri, ART);
    project.update_virtual_docs(&uri, ART);
    let edited = ART.replace("<footer>{{ shared }}</footer>", "<footer>removed</footer>");
    pending_edit(&state, &uri, &edited);
    let current = project.get_virtual_docs(&uri).unwrap();

    assert!(state.get_virtual_docs(&uri).is_none());
    assert!(!Arc::ptr_eq(&previous, &current));
    state.update_virtual_docs(&uri, &edited);
    assert_eq!(
        vize_l0::cstr!("{:#?}", state.get_virtual_docs(&uri).unwrap()),
        vize_l0::cstr!("{current:#?}"),
    );
}

#[test]
fn equal_version_and_bytes_from_a_foreign_or_reopened_document_keep_distinct_owners() {
    let state = ServerState::new();
    let first = Url::parse("file:///First.art.vue").unwrap();
    let second = Url::parse("file:///Second.art.vue").unwrap();
    let previous = open(&state, &first, ART);
    let first_revision = state.documents.get(&first).unwrap().revision();
    state
        .documents
        .open(second.clone(), ART.into(), 1, "vue".into());
    state.cache_virtual_docs(&second, Some(first_revision), VirtualDocuments::new());
    assert!(state.get_virtual_docs(&second).is_none());
    state.documents.await_production(&second);
    let foreign = state.get_virtual_docs(&second).unwrap();
    assert!(!Arc::ptr_eq(&previous, &foreign));

    state.documents.close(&first);
    state
        .documents
        .open(first.clone(), ART.into(), 1, "vue".into());
    assert!(state.get_virtual_docs(&first).is_none());
    state.documents.await_production(&first);
    let reopened = state.get_virtual_docs(&first).unwrap();
    assert!(!Arc::ptr_eq(&previous, &reopened));
    assert_eq!(
        vize_l0::cstr!("{previous:#?}"),
        vize_l0::cstr!("{reopened:#?}")
    );
}

#[test]
fn a_stale_producer_cannot_replace_or_remove_a_newer_projection() {
    let state = ServerState::new();
    let uri = Url::parse("file:///Current.art.vue").unwrap();
    open(&state, &uri, ART);
    let previous_revision = state.documents.get(&uri).unwrap().revision();
    let edited = ART.replace("<footer>{{ shared }}</footer>", "<footer>removed</footer>");
    pending_edit(&state, &uri, &edited);
    let current = state.get_virtual_docs(&uri).unwrap();

    state.update_virtual_docs(&uri, ART);
    state.produce_virtual_docs(&uri, ART, Some(previous_revision));
    state.produce_virtual_docs(&uri, "<art broken", Some(previous_revision));
    state.cache_virtual_docs(&uri, Some(previous_revision), VirtualDocuments::new());
    state.remove_virtual_docs_at_revision(&uri, Some(previous_revision));
    state.remove_cached_virtual_docs_at_revision(&uri, Some(previous_revision));
    assert!(Arc::ptr_eq(
        &current,
        &state.get_virtual_docs(&uri).unwrap()
    ));
}

#[test]
fn an_unowned_producer_cannot_remove_a_newly_opened_documents_facts() {
    let state = ServerState::new();
    let uri = Url::parse("file:///NewOwner.art.vue").unwrap();
    let unowned = state.virtual_source_revision(&uri, ART).unwrap();
    assert_eq!(unowned, None);
    state.update_virtual_docs(&uri, ART);
    let current = open(&state, &uri, ART);

    state.produce_virtual_docs(&uri, "<art broken", unowned);
    state.cache_virtual_docs(&uri, unowned, VirtualDocuments::new());
    state.remove_virtual_docs_at_revision(&uri, unowned);
    state.remove_cached_virtual_docs_at_revision(&uri, unowned);
    assert!(Arc::ptr_eq(
        &current,
        &state.get_virtual_docs(&uri).unwrap()
    ));
}

#[test]
fn an_explicit_unopened_source_replaces_the_closed_owners_cache() {
    let state = ServerState::new();
    let uri = Url::parse("file:///ClosedOwner.art.vue").unwrap();
    let previous = open(&state, &uri, ART);
    state.documents.close(&uri);
    let edited = ART.replace("<footer>{{ shared }}</footer>", "<footer>removed</footer>");
    state.update_virtual_docs(&uri, &edited);
    let current = state.get_virtual_docs(&uri).unwrap();
    let independent = ServerState::new();
    independent.update_virtual_docs(&uri, &edited);
    let expected = independent.get_virtual_docs(&uri).unwrap();
    assert!(!Arc::ptr_eq(&previous, &current));
    assert_eq!(
        vize_l0::cstr!("{current:#?}"),
        vize_l0::cstr!("{expected:#?}")
    );
}
