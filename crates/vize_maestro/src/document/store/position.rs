//! Position snapshots captured under one document-store read.

#[cfg(feature = "native")]
use std::{num::NonZeroU64, sync::Arc};
use tower_lsp::lsp_types::Url;

use super::{DocumentPositionSnapshot, DocumentStore};
#[cfg(all(test, feature = "native"))]
use super::{TEST_DOCUMENT_GETS, note_test_document_get};
use crate::utils::position_to_offset;

/// An authentic owned-source revision captured under this store's live map
/// guard. It borrows only the store handle and request URI, never a map guard.
/// Private fields and the lack of `Clone`/`Copy` prevent minting or duplicating
/// this request input from an arbitrary integer or another owner's version.
/// It identifies the captured source, not a promise that its owner stays open
/// or current. Callers retain the existing public request-currentness barriers.
#[cfg(feature = "native")]
pub(crate) struct CapturedDocumentRevision<'a> {
    store: &'a DocumentStore,
    uri: &'a Url,
    revision: NonZeroU64,
}

#[cfg(feature = "native")]
impl CapturedDocumentRevision<'_> {
    pub(crate) fn was_captured_from(&self, store: &DocumentStore, uri: &Url) -> bool {
        Arc::ptr_eq(&self.store.documents, &store.documents) && self.uri == uri
    }

    pub(crate) fn matches(&self, revision: Option<NonZeroU64>) -> bool {
        revision == Some(self.revision)
    }

    pub(crate) fn is_superseded_by(&self, revision: Option<NonZeroU64>) -> bool {
        revision.is_some_and(|revision| revision > self.revision)
    }
}

impl DocumentStore {
    /// Foreground test-thread get/snapshot accessors, not arbitrary map operations.
    #[cfg(all(test, feature = "native"))]
    pub(crate) fn take_test_document_gets() -> usize {
        TEST_DOCUMENT_GETS.with(|count| count.replace(0))
    }

    /// Capture text and an exact UTF-16 LSP position under one document guard.
    /// Ropey owns the coordinate conversion; requests avoid a second full-text
    /// line scan and release the map guard before any async backend work.
    pub(crate) fn snapshot_at(
        &self,
        uri: &Url,
        position: tower_lsp::lsp_types::Position,
    ) -> Option<DocumentPositionSnapshot> {
        #[cfg(all(test, feature = "native"))]
        note_test_document_get();
        let document = self.documents.get(uri)?;
        let offset = position_to_offset(&document.content, position)?;
        Some(DocumentPositionSnapshot {
            content: document.text_snapshot(),
            offset,
        })
    }

    /// Capture text, position and a private source-revision token under one
    /// document read. Projection lookup can happen after source classification
    /// without hashing/locking the document map a second time on a cache hit.
    #[cfg(feature = "native")]
    pub(crate) fn snapshot_at_with_revision<'a>(
        &'a self,
        uri: &'a Url,
        position: tower_lsp::lsp_types::Position,
    ) -> Option<(
        DocumentPositionSnapshot,
        Option<CapturedDocumentRevision<'a>>,
    )> {
        #[cfg(all(test, feature = "native"))]
        note_test_document_get();
        let document = self.documents.get(uri)?;
        let offset = position_to_offset(&document.content, position)?;
        let snapshot = DocumentPositionSnapshot {
            content: document.text_snapshot(),
            offset,
        };
        let revision =
            NonZeroU64::new(document.revision()).map(|revision| CapturedDocumentRevision {
                store: self,
                uri,
                revision,
            });
        Some((snapshot, revision))
    }
}
