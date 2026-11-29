//! Explicit saves retain the source resolved by their captured predecessor.
use super::{Arc, Generation, MaestroServer, Ordering, Request, SharedReadiness, Url, context};
use crate::document::DocumentStore;
use std::{future::Future, sync::Weak};

#[derive(Clone, Copy, PartialEq, Eq)]
enum RawSource {
    Closed,
    Live(u64),
}
impl RawSource {
    fn capture(documents: &DocumentStore, uri: &Url) -> Self {
        // Copy metadata and release the raw guard before any accepted lookup.
        documents
            .get(uri)
            .map_or(Self::Closed, |document| Self::Live(document.revision()))
    }
}
#[derive(Clone)]
struct Authority {
    reference: Weak<Generation>,
    closed: bool,
}
#[derive(Clone)]
pub(super) struct SourceWitness {
    authority: Option<Authority>,
    raw: RawSource,
}
impl SourceWitness {
    pub(super) fn capture(owner: &SharedReadiness, documents: &DocumentStore, uri: &Url) -> Self {
        let raw = RawSource::capture(documents, uri);
        let authority = owner.accepted.lock().get(uri).map(|generation| Authority {
            reference: Arc::downgrade(generation),
            closed: generation.closed.load(Ordering::Acquire),
        });
        Self { authority, raw }
    }
    pub(super) fn is_closed(&self) -> bool {
        self.raw == RawSource::Closed
    }
    fn is_current(&self, owner: &SharedReadiness, documents: &DocumentStore, uri: &Url) -> bool {
        if RawSource::capture(documents, uri) != self.raw {
            return false;
        }
        // No raw guard remains while acquiring this independent mutex.
        let current = owner.accepted.lock().get(uri).cloned();
        match (&self.authority, current) {
            (None, None) => true, // raw distinguishes untracked LIVE from CLOSED
            (Some(expected), Some(current)) => {
                expected.closed == self.is_closed()
                    && expected
                        .reference
                        .upgrade()
                        .is_some_and(|original| Arc::ptr_eq(&original, &current))
            }
            (Some(expected), None) => {
                // An expired LIVE weak is never promoted to empty. Only the
                // already-proven closed/raw-empty tombstone permits fallback.
                expected.closed && self.is_closed()
            }
            _ => false,
        }
    }
}
pub(super) struct SaveInput {
    owner: SharedReadiness,
    uri: Url,
    documents: DocumentStore,
    predecessor: Option<Arc<Generation>>,
    fallback: Option<SourceWitness>,
}
impl SaveInput {
    pub(super) fn belongs_to(&self, owner: &SharedReadiness) -> bool {
        Arc::ptr_eq(&self.owner, owner)
    }
    async fn resolve(&self) -> Option<SourceWitness> {
        match &self.predecessor {
            Some(predecessor) => predecessor.completion.clone().await,
            None => self.fallback.clone(),
        }
    }
}
pub(super) struct ObservationStamp {
    input: Arc<SaveInput>,
    source: SourceWitness,
}
impl ObservationStamp {
    pub(super) fn is_current(&self) -> bool {
        self.source
            .is_current(&self.input.owner, &self.input.documents, &self.input.uri)
    }
}
impl MaestroServer {
    pub(in crate::server) async fn prepared_observation(
        &self,
        operation: impl Future<Output = ()>,
    ) {
        let input = match context::saved(&self.document_readiness) {
            Ok(Some(input)) => input,
            Ok(None) => {
                operation.await;
                return;
            }
            Err(_) => return,
        };
        let Some(source) = input.resolve().await else {
            return;
        };
        let observation = Arc::new(ObservationStamp { input, source });
        #[cfg(all(test, feature = "native"))]
        let _completion = super::tests::pause_save_ready(&observation.input.uri, &self.state).await;
        if !observation.is_current() {
            return;
        }
        context::run(operation, Some(context::Scope::Observation(observation))).await;
    }
}
pub(super) fn capture(
    owner: &SharedReadiness,
    documents: &DocumentStore,
    request: &Request,
) -> Option<context::Scope> {
    let uri = Url::parse(request.params()?.pointer("/textDocument/uri")?.as_str()?).ok()?;
    let captured = owner.current.lock().get(&uri).cloned();
    // A retired ingress may leave a previous accepted close tail. Its already
    // received producer is still a backward dependency, never a later lookup.
    let predecessor = captured.or_else(|| owner.accepted.lock().get(&uri).cloned());
    let fallback = predecessor
        .is_none()
        .then(|| SourceWitness::capture(owner, documents, &uri));
    Some(context::Scope::Save(Arc::new(SaveInput {
        owner: owner.clone(),
        uri,
        documents: documents.clone(),
        predecessor,
        fallback,
    })))
}

#[cfg(all(test, feature = "native"))]
mod tests;
