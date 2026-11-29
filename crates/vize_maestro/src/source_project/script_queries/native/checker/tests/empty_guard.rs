use super::*;
use tower_lsp::lsp_types::TextDocumentContentChangeEvent;

#[test]
fn complete_empty_packets_keep_source_and_document_guards() {
    let state = ServerState::new();
    let uri = Url::parse("file:///native/EmptyGuards.vue").unwrap();
    let cache = SourceSnapshotCache::default();
    for source in [
        "<script></script>",
        "<!-- 🌱雪 -->\r\n<script setup></script>",
        "<script setup></script><script></script>",
        "<script lang='tsx'></script>",
        "<script/>",
    ] {
        state
            .documents
            .open(uri.clone(), source.into(), 7, "vue".into());
        let snapshot = cache.capture(&state.documents, &uri).unwrap();
        let arena = Allocator::default();
        let owner = lower_sfc_native(&arena, snapshot.source(), options());
        let actual = snapshot
            .script_query_products_with_diagnostics_from(&state, &owner)
            .unwrap();
        let expected = snapshot
            .script_query_products_with_diagnostics(&state)
            .unwrap();
        same(actual.as_ref(), expected.as_ref(), source);
        assert_eq!(
            snapshot.script_query_products_from(&state, &owner).unwrap(),
            snapshot.script_query_products(&state).unwrap(),
            "{source}"
        );
        let copied = source.to_owned();
        let foreign = lower_sfc_native(&arena, &copied, options());
        assert!(matches!(
            snapshot.script_query_products_with_diagnostics_from(&state, &foreign),
            Err(ScriptQueryRefusal::DescriptorSourceMismatch)
        ));
        assert!(state.documents.apply_changes(
            &uri,
            vec![TextDocumentContentChangeEvent {
                range: None,
                range_length: None,
                text: source.to_owned() + "\n",
            }],
            8,
        ));
        assert!(matches!(
            snapshot.script_query_products_with_diagnostics_from(&state, &owner),
            Err(ScriptQueryRefusal::Host(SnapshotRefusal::Superseded))
        ));
        assert!(matches!(
            snapshot.script_query_products_from(&state, &owner),
            Err(ScriptQueryRefusal::Host(SnapshotRefusal::Superseded))
        ));
        state.documents.close(&uri);
        assert!(matches!(
            snapshot.script_query_products_with_diagnostics_from(&state, &owner),
            Err(ScriptQueryRefusal::Host(SnapshotRefusal::MissingDocument))
        ));
        state
            .documents
            .open(uri.clone(), source.into(), 7, "vue".into());
        assert!(matches!(
            snapshot.script_query_products_with_diagnostics_from(&state, &owner),
            Err(ScriptQueryRefusal::Host(SnapshotRefusal::Superseded))
        ));
    }
}

#[test]
fn guarded_empty_completion_still_checks_cancellation_and_publication() {
    use crate::runtime::block_on;

    let state = ServerState::new();
    let uri = Url::parse("file:///native/EmptyPublication.vue").unwrap();
    for source in ["<script></script>", "<script setup></script>"] {
        state
            .documents
            .open(uri.clone(), source.into(), 7, "vue".into());
        let cache = SourceSnapshotCache::default();
        let snapshot = cache.capture(&state.documents, &uri).unwrap();
        let arena = Allocator::default();
        let owner = lower_sfc_native(&arena, snapshot.source(), options());
        for cancel in [true, false] {
            let (query, cancellation) = cache.begin_query(&state.documents, &uri).unwrap();
            let state_ref = &state;
            let owner_ref = &owner;
            let response = block_on(query.run(&state.documents, |snapshot| async move {
                snapshot.script_query_products_with_diagnostics_from(state_ref, owner_ref)
            }))
            .unwrap();
            if cancel {
                cancellation.abort();
                assert!(matches!(
                    response.publish(&state.documents, |answer| answer),
                    Err(SnapshotRefusal::Cancelled)
                ));
            } else {
                assert!(state.documents.apply_changes(
                    &uri,
                    vec![TextDocumentContentChangeEvent {
                        range: None,
                        range_length: None,
                        text: source.to_owned() + "\n",
                    }],
                    8,
                ));
                assert!(matches!(
                    response.publish(&state.documents, |answer| answer),
                    Err(SnapshotRefusal::Superseded)
                ));
            }
        }
    }
}
