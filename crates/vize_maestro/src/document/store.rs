//! Document store implementation using Rope for efficient text operations.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "project owners share buffers and protocol consumers require std String"
)]

#[cfg(feature = "native")]
mod closed;
mod edits;
mod structural_navigation;
mod text_batches;
mod text_snapshot;
mod unopened;
mod uri_snapshot;

#[cfg(feature = "native")]
use std::num::NonZeroU64;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, OnceLock};

use dashmap::DashMap;
use tower_lsp::lsp_types::{TextDocumentContentChangeEvent, Url};

use self::text_snapshot::TextSnapshotCache;
use self::uri_snapshot::UriSnapshotCache;
use super::DocumentText;
use super::edit_cancel::EditCancellation;
use crate::ide::references::StructuralSnapshotCell;
use crate::utils::position_to_offset;

/// Source of [`Document::revision`] stamps.
///
/// Process-global and monotonic, so a stamp identifies one exact content
/// snapshot across the whole server for the lifetime of the process. The
/// client-supplied `version` cannot do this job: it is chosen by the editor,
/// resets on reopen, and is reused across documents, so equal versions do not
/// imply equal text.
static NEXT_DOCUMENT_REVISION: AtomicU64 = AtomicU64::new(1);

#[cfg(all(test, feature = "native"))]
std::thread_local! {
    static TEST_DOCUMENT_GETS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

#[cfg(all(test, feature = "native"))]
fn note_test_document_get() {
    TEST_DOCUMENT_GETS.with(|count| count.set(count.get() + 1));
}

fn next_revision() -> u64 {
    NEXT_DOCUMENT_REVISION.fetch_add(1, Ordering::Relaxed)
}

/// A document managed by the LSP server.
#[derive(Debug)]
pub struct Document {
    /// Document URI
    pub uri: Url,
    /// Document version
    pub version: i32,
    /// Document content stored as a rope for efficient editing
    content: DocumentText,
    /// Language ID (e.g., "vue", "typescript")
    pub language_id: String,
    /// Monotonic stamp for the exact content this document currently holds.
    ///
    /// Bumped by every mutation. Caches that key derived data on a document
    /// compare this instead of `version`: an unchanged stamp is proof the
    /// content is byte-identical, which is what makes reusing a cached
    /// snapshot safe rather than merely likely.
    revision: u64,
    /// A revision whose notification stored it but has not produced its
    /// virtual documents yet; zero otherwise.
    awaiting_revision: AtomicU64,
    /// Lazily computed structural petite-vue detection result, memoized per
    /// document version so per-request consumers (completion, definition, ...)
    /// never re-scan the content. Reset on every edit.
    petite_vue_detected: OnceLock<bool>,
    /// Requests share this revision's flat text and can release the document
    /// guard before awaiting a hover, completion, navigation or rename.
    text_snapshot: OnceLock<Arc<String>>,
    structural_snapshot: OnceLock<Arc<StructuralSnapshotCell>>,
    /// Retain the template analysis across edits to this open document.
    #[cfg(feature = "experimental-resident-template-passes")]
    pub(crate) template_passes:
        OnceLock<Arc<parking_lot::Mutex<vize_incremental::template::TemplateDocument>>>,
    #[cfg(feature = "native")]
    native: Option<edits::CarriedNative>,
}

impl Document {
    /// Create a new document.
    pub fn new(uri: Url, content: String, version: i32, language_id: String) -> Self {
        let content = Arc::new(content);
        let text_snapshot = OnceLock::new();
        let _ = text_snapshot.set(Arc::clone(&content));
        Self {
            uri,
            version,
            content: DocumentText::new(content.as_str()),
            language_id,
            revision: next_revision(),
            awaiting_revision: AtomicU64::new(0),
            petite_vue_detected: OnceLock::new(),
            text_snapshot,
            structural_snapshot: OnceLock::new(),
            #[cfg(feature = "experimental-resident-template-passes")]
            template_passes: OnceLock::new(),
            #[cfg(feature = "native")]
            native: None,
        }
    }

    /// Equal stamps identify the same text. Each edit and reopen gets a fresh
    /// process-global stamp, independent of the client-supplied version.
    #[inline]
    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// Its notification will produce this revision once configuration allows.
    pub(crate) fn await_production(&self) {
        self.awaiting_revision
            .store(self.revision, Ordering::Release);
    }

    /// Claim the production of this revision if it is still awaited.
    pub(crate) fn claim_production(&self, revision: u64) -> bool {
        self.awaiting_revision
            .compare_exchange(revision, 0, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    }

    /// Whether the document structurally uses petite-vue (see
    /// [`vize_l0::dialect::detect_petite_vue_document`]).
    ///
    /// Computed at most once per document version; edits invalidate the cache.
    pub fn petite_vue_detected(&self) -> bool {
        *self
            .petite_vue_detected
            .get_or_init(|| vize_l0::dialect::detect_petite_vue_document(self.flat_text()))
    }

    /// Get the document content as a string.
    pub fn text(&self) -> String {
        self.flat_text().to_owned()
    }

    /// Whether `source` is byte-identical to this document revision.
    #[inline]
    pub fn has_text(&self, source: &str) -> bool {
        self.flat_text() == source
    }

    /// UTF-8 byte length without flattening the resident rope.
    #[inline]
    pub fn byte_len(&self) -> usize {
        self.content.len_bytes()
    }

    /// Shared owned text for this exact document revision.
    pub fn text_snapshot(&self) -> Arc<String> {
        Arc::clone(
            self.text_snapshot
                .get_or_init(|| Arc::new(self.content.to_string())),
        )
    }

    fn flat_text(&self) -> &str {
        self.text_snapshot
            .get_or_init(|| Arc::new(self.content.to_string()))
            .as_str()
    }

    /// Get the number of lines in the document.
    pub fn line_count(&self) -> usize {
        self.content.len_lines()
    }

    /// Get a specific line (0-indexed).
    pub fn line(&self, line_idx: usize) -> Option<String> {
        if line_idx >= self.content.len_lines() {
            return None;
        }
        Some(self.content.line(line_idx).to_string())
    }
}

/// Guard-free request input captured from one exact document revision.
pub(crate) struct DocumentPositionSnapshot {
    pub(crate) content: Arc<String>,
    pub(crate) offset: usize,
}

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

/// Thread-safe document store.
#[derive(Clone)]
pub struct DocumentStore {
    documents: Arc<DashMap<Url, Document>>,
    uri_snapshots: Arc<UriSnapshotCache>,
    text_snapshots: Arc<TextSnapshotCache>,
    text_revision: Arc<AtomicU64>,
    vue_text_snapshots: Arc<TextSnapshotCache>,
    vue_revision: Arc<AtomicU64>,
    revision: Arc<AtomicU64>,
    mutations: Arc<AtomicUsize>,
    edits: Arc<EditCancellation>,
}

impl Default for DocumentStore {
    fn default() -> Self {
        Self::new()
    }
}

impl DocumentStore {
    /// Foreground test-thread get/snapshot accessors, not arbitrary map operations.
    #[cfg(all(test, feature = "native"))]
    pub(crate) fn take_test_document_gets() -> usize {
        TEST_DOCUMENT_GETS.with(|count| count.replace(0))
    }

    /// Create a new document store.
    pub fn new() -> Self {
        Self {
            documents: Arc::new(DashMap::new()),
            uri_snapshots: Arc::default(),
            text_snapshots: Arc::default(),
            text_revision: Arc::new(AtomicU64::new(0)),
            vue_text_snapshots: Arc::default(),
            vue_revision: Arc::new(AtomicU64::new(0)),
            revision: Arc::new(AtomicU64::new(0)),
            mutations: Arc::new(AtomicUsize::new(0)),
            edits: Arc::default(),
        }
    }

    /// Open a new document.
    pub fn open(&self, uri: Url, content: String, version: i32, language_id: String) {
        let _mutation = self.source_set_mutation();
        let uri_set = self.uri_snapshots.mutation(&uri, None);
        let doc = Document::new(uri.clone(), content, version, language_id);
        self.documents.insert(uri.clone(), doc);
        self.text_revision.fetch_add(1, Ordering::Release);
        if is_vue_uri(&uri) {
            self.vue_revision.fetch_add(1, Ordering::Release);
        }
        self.revision.fetch_add(1, Ordering::Release);
        uri_set.opened(uri);
    }

    /// Close a document.
    pub fn close(&self, uri: &Url) {
        if !self.documents.contains_key(uri) {
            return;
        }
        let _mutation = self.source_set_mutation();
        let uri_set = self.uri_snapshots.mutation(uri, None);
        if self.documents.remove(uri).is_some() {
            self.text_revision.fetch_add(1, Ordering::Release);
            if is_vue_uri(uri) {
                self.vue_revision.fetch_add(1, Ordering::Release);
            }
            self.revision.fetch_add(1, Ordering::Release);
            uri_set.closed(uri);
        }
    }

    /// Rename an open document while preserving its content and version.
    pub fn rename(&self, old_uri: &Url, new_uri: Url) -> bool {
        if old_uri == &new_uri {
            return self.documents.contains_key(old_uri);
        }

        if self.documents.contains_key(&new_uri) {
            return false;
        }

        if !self.documents.contains_key(old_uri) {
            return false;
        }
        let _mutation = self.source_set_mutation();
        let uri_set = self.uri_snapshots.mutation(old_uri, Some(&new_uri));

        // The optimistic checks above avoid stamping obvious no-ops. Repeat
        // them after acquiring the URI stripes so conflicting key mutations
        // and their cache commits have one order.
        if self.documents.contains_key(&new_uri) || !self.documents.contains_key(old_uri) {
            return false;
        }

        let Some((_, mut document)) = self.documents.remove(old_uri) else {
            return false;
        };

        document.uri = new_uri.clone();
        document.structural_snapshot = OnceLock::new();
        // A rename moves the same text to a new path. Overlay consumers key on
        // the path, so the entry they cached under the old URI must not be
        // mistaken for this one; a fresh stamp keeps the two unrelatable.
        document.revision = next_revision();
        self.documents.insert(new_uri.clone(), document);
        self.text_revision.fetch_add(1, Ordering::Release);
        if is_vue_uri(old_uri) || is_vue_uri(&new_uri) {
            self.vue_revision.fetch_add(1, Ordering::Release);
        }
        self.revision.fetch_add(1, Ordering::Release);
        uri_set.renamed(old_uri, new_uri);
        true
    }

    /// Get a document by URI.
    pub fn get(&self, uri: &Url) -> Option<dashmap::mapref::one::Ref<'_, Url, Document>> {
        #[cfg(all(test, feature = "native"))]
        note_test_document_get();
        self.documents.get(uri)
    }

    /// Get a mutable reference to a document.
    pub fn get_mut(&self, uri: &Url) -> Option<dashmap::mapref::one::RefMut<'_, Url, Document>> {
        let mut document = self.documents.get_mut(uri)?;
        document.revision = next_revision();
        document.petite_vue_detected = OnceLock::new();
        document.text_snapshot = OnceLock::new();
        document.structural_snapshot = OnceLock::new();
        self.text_revision.fetch_add(1, Ordering::Release);
        if is_vue_uri(uri) {
            self.vue_revision.fetch_add(1, Ordering::Release);
        }
        self.revision.fetch_add(1, Ordering::Release);
        Some(document)
    }

    /// Owned snapshot of a document's text, holding no lock on return.
    ///
    /// Prefer this over [`Self::get`] whenever the text outlives a statement:
    /// [`Self::get`] hands back a `DashMap` shard read guard, and the LSP runs
    /// every handler on one executor thread. A guard that is still alive at an
    /// `.await` therefore blocks the whole server the moment a concurrently
    /// polled handler writes the same shard — `apply_changes`/`open`/`close`
    /// all park forever on the shard's write lock, which the suspended reader
    /// can only release by being polled on that same parked thread (#3315).
    pub fn text(&self, uri: &Url) -> Option<String> {
        self.documents.get(uri).map(|document| document.text())
    }

    /// Requests may produce this stored revision before its notification does.
    pub(crate) fn await_production(&self, uri: &Url) {
        if let Some(document) = self.documents.get(uri) {
            document.await_production();
        }
    }

    /// Shared immutable text for one exact revision, with no shard guard on
    /// return. Cloning the `Arc` is allocation-free on a warm revision.
    pub fn text_snapshot(&self, uri: &Url) -> Option<Arc<String>> {
        self.documents
            .get(uri)
            .map(|document| document.text_snapshot())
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

    /// Owned snapshot of a document's version, holding no lock on return.
    ///
    /// Same lock discipline as [`Self::text`]: this is the version comparison a
    /// diagnostics pass makes between its `.await` points to notice that a newer
    /// `didChange` has superseded it, so it must not leave a shard guard behind.
    pub fn version(&self, uri: &Url) -> Option<i32> {
        self.documents.get(uri).map(|document| document.version)
    }

    /// Apply changes to a document.
    pub fn apply_changes(
        &self,
        uri: &Url,
        changes: Vec<TextDocumentContentChangeEvent>,
        version: i32,
    ) -> bool {
        let Some(mut doc) = self.documents.get_mut(uri) else {
            return false;
        };
        // tower-lsp polls notification handlers concurrently. Preserve the
        // LSP version order even if a newer didChange reaches the store first.
        if version <= doc.version {
            return false;
        }
        let _mutation = self.source_set_mutation();
        self.text_revision.fetch_add(1, Ordering::Release);
        if is_vue_uri(uri) {
            self.vue_revision.fetch_add(1, Ordering::Release);
        }
        for change in changes {
            doc.apply_change(&change, version);
        }
        self.revision.fetch_add(1, Ordering::Release);
        true
    }

    /// Stamp of the open source set, including close and rename operations.
    pub(crate) fn revision(&self) -> u64 {
        self.revision.load(Ordering::Acquire)
    }

    /// Capture only between complete foreground source-set mutations. A stamp
    /// read during an insert/change/close cannot bind the partially updated set.
    #[cfg(feature = "native")]
    pub(crate) fn stable_revision(&self) -> Option<u64> {
        if self.mutations.load(Ordering::Acquire) != 0 {
            return None;
        }
        let revision = self.revision();
        (self.mutations.load(Ordering::Acquire) == 0 && revision == self.revision())
            .then_some(revision)
    }

    /// Run a request until it completes, or `None` once any open source is
    /// opened, edited, renamed or closed.
    pub(crate) async fn until_edited<F: std::future::Future>(
        &self,
        future: F,
    ) -> Option<F::Output> {
        self.edits.until_edited(future).await
    }

    fn source_set_mutation(&self) -> SourceSetMutation<'_> {
        self.mutations.fetch_add(1, Ordering::AcqRel);
        self.revision.fetch_add(1, Ordering::Release);
        SourceSetMutation(self)
    }

    /// Check if a document exists.
    pub fn contains(&self, uri: &Url) -> bool {
        self.documents.contains_key(uri)
    }

    /// Get a sorted immutable snapshot of all open document URIs.
    ///
    /// Completed key mutations advance the snapshot generation. In-flight
    /// mutations remain invisible until their complete delta is published, so
    /// stale `Arc`s stay valid without exposing rename remove/insert windows.
    pub fn uris(&self) -> Arc<[Url]> {
        vize_l0::micro_count!("lsp.document_store.uris.calls", 1);
        let snapshot = vize_l0::micro_span!(
            "lsp.document_store.uris.clone_snapshot",
            self.uri_snapshots.snapshot()
        );
        vize_l0::micro_count!("lsp.document_store.uris.returned_items", snapshot.len());
        vize_l0::micro_count!(
            "lsp.document_store.uris.returned_uri_utf8_bytes",
            snapshot
                .iter()
                .map(|uri| uri.as_str().len() as u64)
                .sum::<u64>()
        );
        snapshot
    }

    /// Get the number of open documents.
    pub fn len(&self) -> usize {
        self.documents.len()
    }

    /// Check if the store is empty.
    pub fn is_empty(&self) -> bool {
        self.documents.is_empty()
    }

    /// Iterate over all documents.
    pub fn iter(&self) -> dashmap::iter::Iter<'_, Url, Document> {
        self.documents.iter()
    }
}

#[inline]
fn is_vue_uri(uri: &Url) -> bool {
    uri.path().ends_with(".vue")
}

struct SourceSetMutation<'a>(&'a DocumentStore);
impl Drop for SourceSetMutation<'_> {
    fn drop(&mut self) {
        self.0.revision.fetch_add(1, Ordering::Release);
        self.0.mutations.fetch_sub(1, Ordering::Release);
        self.0.edits.cancel();
    }
}

#[cfg(test)]
mod snapshot_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod uri_snapshot_tests;
#[cfg(test)]
mod version_tests;

#[cfg(any(
    feature = "experimental-scss-definitions",
    feature = "experimental-literal-products"
))]
impl Document {
    pub(crate) fn position_text(&self) -> &DocumentText {
        &self.content
    }
}
