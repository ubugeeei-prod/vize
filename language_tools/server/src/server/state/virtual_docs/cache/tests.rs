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
            let uri = Url::parse(&vize_shared_lib::cstr!("file:///{name}")).unwrap();
            let original = original.replace('\n', newline);
            let previous = open(&state, &uri, &original);
            let edited = original
                .replace(
                    "<art title=",
                    &vize_shared_lib::cstr!("<!-- edited Ω🧭 -->{newline}<art title="),
                )
                .replace(
                    "<main>",
                    &vize_shared_lib::cstr!("<!-- edited Ω🧭 -->{newline}<main>"),
                )
                .replace("<footer>{{ shared }}</footer>", "<footer>removed</footer>");
            pending_edit(&state, &uri, &edited);

            let independent = ServerState::new();
            let expected = open(&independent, &uri, &edited);
            let actual = state.get_virtual_docs(&uri).unwrap();
            assert!(!Arc::ptr_eq(&previous, &actual));
            assert_eq!(
                vize_shared_lib::cstr!("{actual:#?}"),
                vize_shared_lib::cstr!("{expected:#?}")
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
        vize_shared_lib::cstr!("{:#?}", state.get_virtual_docs(&uri).unwrap()),
        vize_shared_lib::cstr!("{current:#?}"),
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
        vize_shared_lib::cstr!("{previous:#?}"),
        vize_shared_lib::cstr!("{reopened:#?}")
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
        vize_shared_lib::cstr!("{current:#?}"),
        vize_shared_lib::cstr!("{expected:#?}")
    );
}

#[cfg(feature = "native")]
fn captured_revision<'a>(
    state: &'a ServerState,
    uri: &'a Url,
) -> crate::document::CapturedDocumentRevision<'a> {
    state
        .documents
        .snapshot_at_with_revision(uri, tower_lsp::lsp_types::Position::new(0, 0))
        .unwrap()
        .1
        .unwrap()
}

#[cfg(feature = "native")]
#[test]
fn an_independent_store_with_the_same_uri_version_and_bytes_has_a_foreign_token() {
    let state = ServerState::new();
    let foreign = ServerState::new();
    let uri = Url::parse("file:///SameUriToken.art.vue").unwrap();
    let current = open(&state, &uri, ART);
    open(&foreign, &uri, ART);
    {
        let own = state.documents.get(&uri).unwrap();
        let other = foreign.documents.get(&uri).unwrap();
        assert_eq!(own.key(), other.key());
        assert_eq!(own.version, other.version);
        assert!(own.has_text(ART) && other.has_text(ART));
        assert_ne!(own.revision(), other.revision());
    }
    let foreign_token = captured_revision(&foreign, &uri);
    crate::document::DocumentStore::take_test_document_gets();
    super::take_test_virtual_gets();
    assert!(
        state
            .get_virtual_docs_for_position(&uri, foreign_token)
            .is_none()
    );
    assert_eq!(crate::document::DocumentStore::take_test_document_gets(), 0);
    assert_eq!(super::take_test_virtual_gets(), 0);
    let own_token = captured_revision(&state, &uri);
    assert!(Arc::ptr_eq(
        &current,
        &state
            .get_virtual_docs_for_position(&uri, own_token)
            .unwrap()
    ));
}

#[cfg(feature = "native")]
#[test]
fn a_token_for_another_uri_cannot_lend_cached_facts_or_claim_production() {
    let state = ServerState::new();
    let first = Url::parse("file:///FirstToken.art.vue").unwrap();
    let other = Url::parse("file:///OtherToken.art.vue").unwrap();
    open(&state, &first, ART);
    let expected = open(&state, &other, ART);
    state.documents.await_production(&other);
    let revision = state.documents.get(&other).unwrap().revision();
    let foreign_uri_token = captured_revision(&state, &first);
    assert!(
        state
            .get_virtual_docs_for_position(&other, foreign_uri_token)
            .is_none()
    );
    assert!(Arc::ptr_eq(
        &expected,
        &state.get_virtual_docs(&other).unwrap()
    ));
    assert!(
        state
            .documents
            .get(&other)
            .unwrap()
            .claim_production(revision)
    );
}

#[cfg(feature = "native")]
#[test]
fn a_valid_publication_before_the_late_read_is_reused_without_claiming_production() {
    for use_captured_revision in [false, true] {
        let state = ServerState::new();
        let uri = Url::parse("file:///LatePublication.art.vue").unwrap();
        state
            .documents
            .open(uri.clone(), ART.into(), 1, "vue".into());
        state.documents.await_production(&uri);
        let token = captured_revision(&state, &uri);
        assert!(state.cached_virtual_docs(&uri).is_none());
        // Real notification producer paused after guarded publication but
        // before update_virtual_docs clears its production claim.
        let revision = state.virtual_source_revision(&uri, ART).unwrap().unwrap();
        state.produce_virtual_docs(&uri, ART, Some(revision));
        let published = state.cached_virtual_docs(&uri).unwrap();
        let result = if use_captured_revision {
            state.get_virtual_docs_for_position(&uri, token).unwrap()
        } else {
            state.get_virtual_docs(&uri).unwrap()
        };
        assert!(Arc::ptr_eq(&published, &result));
        assert!(
            state
                .documents
                .get(&uri)
                .unwrap()
                .claim_production(revision)
        );
    }
}

#[cfg(feature = "native")]
#[test]
fn a_newer_publication_during_classification_is_reused_before_any_new_claim() {
    let state = ServerState::new();
    let uri = Url::parse("file:///SupersededCapture.art.vue").unwrap();
    state
        .documents
        .open(uri.clone(), ART.into(), 1, "vue".into());
    let token = captured_revision(&state, &uri);
    let edited = ART.replace("<footer>{{ shared }}</footer>", "<footer>removed</footer>");
    pending_edit(&state, &uri, &edited);
    let revision = state
        .virtual_source_revision(&uri, &edited)
        .unwrap()
        .unwrap();
    state.produce_virtual_docs(&uri, &edited, Some(revision));
    let published = state.cached_virtual_docs(&uri).unwrap();
    crate::document::DocumentStore::take_test_document_gets();
    super::take_test_virtual_gets();
    let result = state.get_virtual_docs_for_position(&uri, token).unwrap();
    assert!(Arc::ptr_eq(&published, &result));
    // Superseded input requires the original current-owner getter. Its
    // revalidation has one extra cache probe; do not call this all-path faster.
    assert_eq!(crate::document::DocumentStore::take_test_document_gets(), 1);
    assert_eq!(super::take_test_virtual_gets(), 2);
    assert!(
        state
            .documents
            .get(&uri)
            .unwrap()
            .claim_production(revision)
    );
}

#[cfg(feature = "native")]
#[test]
fn an_owner_changed_after_a_late_miss_is_revalidated_before_claiming() {
    let state = ServerState::new();
    let uri = Url::parse("file:///OwnerAfterMiss.art.vue").unwrap();
    state
        .documents
        .open(uri.clone(), ART.into(), 1, "vue".into());
    let token = captured_revision(&state, &uri);
    assert!(state.cached_virtual_docs(&uri).is_none());
    let edited = ART.replace("<footer>{{ shared }}</footer>", "<footer>removed</footer>");
    pending_edit(&state, &uri, &edited);
    let revision = state
        .virtual_source_revision(&uri, &edited)
        .unwrap()
        .unwrap();
    state.produce_virtual_docs(&uri, &edited, Some(revision));
    let published = state.cached_virtual_docs(&uri).unwrap();
    crate::document::DocumentStore::take_test_document_gets();
    super::take_test_virtual_gets();
    let result = state
        .get_virtual_docs_after_position_miss(&uri, &token)
        .unwrap();
    assert!(Arc::ptr_eq(&published, &result));
    assert_eq!(crate::document::DocumentStore::take_test_document_gets(), 2);
    assert_eq!(super::take_test_virtual_gets(), 1);
    assert!(
        state
            .documents
            .get(&uri)
            .unwrap()
            .claim_production(revision)
    );
}

#[cfg(feature = "native")]
#[test]
fn an_unowned_packet_cannot_authorize_a_captured_open_or_reopened_owner() {
    let state = ServerState::new();
    let uri = Url::parse("file:///UnownedPosition.art.vue").unwrap();
    state.update_virtual_docs(&uri, ART);
    let unowned = state.get_virtual_docs(&uri).unwrap();
    state
        .documents
        .open(uri.clone(), ART.into(), 1, "vue".into());
    let closing = captured_revision(&state, &uri);
    state.documents.close(&uri);
    crate::document::DocumentStore::take_test_document_gets();
    super::take_test_virtual_gets();
    let closed = state.get_virtual_docs_for_position(&uri, closing).unwrap();
    assert!(Arc::ptr_eq(&unowned, &closed));
    assert_eq!(crate::document::DocumentStore::take_test_document_gets(), 3);
    assert_eq!(super::take_test_virtual_gets(), 2);
    state
        .documents
        .open(uri.clone(), ART.into(), 1, "vue".into());
    assert!(
        state
            .get_virtual_docs_for_position(&uri, captured_revision(&state, &uri))
            .is_none()
    );
    state.documents.await_production(&uri);
    let first = state
        .get_virtual_docs_for_position(&uri, captured_revision(&state, &uri))
        .unwrap();
    assert!(!Arc::ptr_eq(&unowned, &first));
    state.documents.close(&uri);
    state
        .documents
        .open(uri.clone(), ART.into(), 1, "vue".into());
    assert!(
        state
            .get_virtual_docs_for_position(&uri, captured_revision(&state, &uri))
            .is_none()
    );
}

#[cfg(feature = "native")]
#[test]
fn positioned_warm_and_cold_paths_remove_one_document_get_without_extra_cache_gets() {
    use crate::document::DocumentStore;
    use crate::ide::IdeContext;
    use tower_lsp::lsp_types::Position;
    for source in [ART, SFC] {
        for case in [
            "warm",
            "cold-no-claim",
            "cold-pending",
            "pending-old-packet",
        ] {
            let mut observations = Vec::new();
            for captured in [false, true] {
                let state = ServerState::new();
                let uri = Url::parse(if source == ART {
                    "file:///Count.art.vue"
                } else {
                    "file:///Count.vue"
                })
                .unwrap();
                state
                    .documents
                    .open(uri.clone(), source.into(), 1, "vue".into());
                if case == "warm" || case == "pending-old-packet" {
                    state.update_virtual_docs(&uri, source);
                }
                if case == "cold-pending" {
                    state.documents.await_production(&uri);
                }
                if case == "pending-old-packet" {
                    pending_edit(&state, &uri, &source.replace("outer", "changed"));
                }
                DocumentStore::take_test_document_gets();
                super::take_test_virtual_gets();
                let context = if captured {
                    IdeContext::at_position(&state, &uri, Position::new(0, 0)).unwrap()
                } else {
                    // Exactly the old at_position sequence: original snapshot,
                    // unchanged classification, original current-owner getter.
                    let snapshot = state
                        .documents
                        .snapshot_at(&uri, Position::new(0, 0))
                        .unwrap();
                    IdeContext::with_content(&state, &uri, snapshot.offset, snapshot.content)
                };
                let gets = DocumentStore::take_test_document_gets();
                let cache_gets = super::take_test_virtual_gets();
                let projection = context
                    .virtual_docs
                    .as_ref()
                    .map(|docs| vize_shared_lib::cstr!("{docs:#?}"));
                observations.push((gets, cache_gets, projection));
            }
            let (old, new) = (&observations[0], &observations[1]);
            assert_eq!(old.0, new.0 + 1, "document get accessors: {case}");
            assert_eq!(old.1, new.1, "virtual cache reads: {case}");
            assert_eq!(old.2, new.2, "complete source projection: {case}");
            if case == "warm" {
                assert_eq!((old.0, old.1, new.0, new.1), (2, 1, 1, 1));
            }
            if case == "cold-no-claim" {
                assert_eq!((old.0, old.1, new.0, new.1), (4, 2, 3, 2));
            }
        }
    }
}
