//! Retire metadata only while the exact raw URI cannot reopen.
use super::{DocumentStore, Url};
use dashmap::mapref::entry::Entry;

impl DocumentStore {
    /// Keep the vacant entry's shard guard through this synchronous callback.
    /// The callback must not touch documents, await, or drop its last owner Arc.
    pub(crate) fn while_uri_absent<T>(&self, uri: &Url, apply: impl FnOnce() -> T) -> Option<T> {
        match self.documents.entry(uri.clone()) {
            Entry::Vacant(_guard) => Some(apply()),
            Entry::Occupied(_) => None,
        }
    }
}
