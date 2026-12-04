//! Short source-cache mutations may also need to bind the absence of an owner.

use dashmap::mapref::entry::Entry;
use tower_lsp::lsp_types::Url;

use super::DocumentStore;

impl DocumentStore {
    /// Keep an open from racing an explicitly unopened source publication.
    /// The callback must not parse, await, or look up another document.
    pub(crate) fn with_unopened_document(&self, uri: &Url, apply: impl FnOnce()) -> bool {
        let Entry::Vacant(absent) = self.documents.entry(uri.clone()) else {
            return false;
        };
        apply();
        drop(absent);
        true
    }
}
