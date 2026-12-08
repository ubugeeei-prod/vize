//! A virtual snapshot belongs to the exact source that produced it.

use dashmap::mapref::entry::Entry;
use std::{num::NonZeroU64, sync::Arc};
use tower_lsp::lsp_types::Url;

use crate::server::ServerState;
use crate::virtual_code::VirtualDocuments;

#[cfg(all(test, feature = "native"))]
std::thread_local! {
    static TEST_VIRTUAL_GETS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(all(test, feature = "native"))]
fn note_test_virtual_get() {
    TEST_VIRTUAL_GETS.with(|count| count.set(count.get() + 1));
}

#[cfg(all(test, feature = "native"))]
fn take_test_virtual_gets() -> usize {
    TEST_VIRTUAL_GETS.with(|count| count.replace(0))
}

pub(in crate::server::state) struct CachedVirtualDocuments {
    revision: Option<NonZeroU64>,
    documents: Arc<VirtualDocuments>,
}

impl ServerState {
    /// `Some(None)` is an explicitly supplied, unopened source. An opened
    /// document with different text cannot lend its revision to that source.
    pub(super) fn virtual_source_revision(&self, uri: &Url, source: &str) -> Option<Option<u64>> {
        match self.documents.get(uri) {
            Some(document) => document
                .has_text(source)
                .then_some(Some(document.revision())),
            None => Some(None),
        }
    }

    /// No guard crosses a parser, recursive document lookup, or `.await`.
    /// Hold the current source guard only for the short cache mutation.
    pub(super) fn with_virtual_revision(
        &self,
        uri: &Url,
        revision: Option<u64>,
        apply: impl FnOnce(),
    ) -> bool {
        let document = self.documents.get(uri);
        if document.as_ref().map(|document| document.revision()) != revision {
            return false;
        }
        if revision.is_none() {
            drop(document);
            return self.documents.with_unopened_document(uri, apply);
        }
        apply();
        true
    }

    pub(super) fn cache_virtual_docs(
        &self,
        uri: &Url,
        revision: Option<u64>,
        documents: VirtualDocuments,
    ) {
        let key = match revision {
            Some(revision) => {
                let Some(revision) = NonZeroU64::new(revision) else {
                    return;
                };
                Some(revision)
            }
            None => None,
        };
        self.with_virtual_revision(uri, revision, || {
            let packet = CachedVirtualDocuments {
                revision: key,
                documents: Arc::new(documents),
            };
            match self.virtual_docs_cache.entry(uri.clone()) {
                Entry::Occupied(mut entry) => {
                    if key.is_none() || entry.get().revision <= key {
                        entry.insert(packet);
                    }
                }
                Entry::Vacant(entry) => {
                    entry.insert(packet);
                }
            }
        });
    }

    pub(super) fn cached_virtual_docs(&self, uri: &Url) -> Option<Arc<VirtualDocuments>> {
        let document = self.documents.get(uri);
        let revision = match &document {
            Some(document) => Some(NonZeroU64::new(document.revision())?),
            None => None,
        };
        #[cfg(all(test, feature = "native"))]
        note_test_virtual_get();
        let packet = self.virtual_docs_cache.get(uri)?;
        if packet.revision != revision {
            return None;
        }
        let snapshot = Arc::clone(&packet.documents);
        drop(packet);
        // A missing owner supplies no read guard: a concurrent open must not
        // turn an unowned snapshot into the new document's authority.
        if document.is_none() && self.documents.get(uri).is_some() {
            return None;
        }
        Some(snapshot)
    }

    /// Read immutable facts for an authenticated positioned source after its
    /// classification. Only an exact globally unique revision can lend its
    /// cached facts to that owned input; an unowned packet never matches.
    #[cfg(feature = "native")]
    pub(crate) fn get_virtual_docs_for_position(
        &self,
        uri: &Url,
        revision: crate::document::CapturedDocumentRevision<'_>,
    ) -> Option<Arc<VirtualDocuments>> {
        if !revision.was_captured_from(&self.documents, uri) {
            return None;
        }
        #[cfg(all(test, feature = "native"))]
        note_test_virtual_get();
        let newer = match self.virtual_docs_cache.get(uri) {
            Some(packet) => {
                if revision.matches(packet.revision) {
                    return Some(Arc::clone(&packet.documents));
                }
                revision.is_superseded_by(packet.revision)
            }
            None => false,
        };
        // No cache guard crosses a document read, production or parser. A
        // newer packet may already be a valid current publication: reuse it
        // through the original getter before considering a production claim.
        if newer {
            return self.get_virtual_docs(uri);
        }
        self.get_virtual_docs_after_position_miss(uri, &revision)
    }

    pub(super) fn remove_virtual_docs_at_revision(&self, uri: &Url, revision: Option<u64>) {
        self.with_virtual_revision(uri, revision, || self.remove_virtual_docs(uri));
    }

    pub(super) fn remove_cached_virtual_docs_at_revision(&self, uri: &Url, revision: Option<u64>) {
        self.with_virtual_revision(uri, revision, || {
            self.virtual_docs_cache.remove(uri);
        });
    }
}

#[cfg(test)]
mod tests;
