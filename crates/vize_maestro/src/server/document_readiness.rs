//! Receive-order generations separate source preparation from diagnostic tails.
#![expect(
    clippy::disallowed_types,
    reason = "transport-owned futures retain exact shared source generations"
)]
use super::MaestroServer;
use futures::{
    FutureExt,
    channel::oneshot,
    future::{BoxFuture, Shared},
};
use parking_lot::Mutex;
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    task::{Context, Poll},
};
use tower::Service;
use tower_lsp::{
    LspService,
    jsonrpc::{Error, Request, Response, Result},
    lsp_types::Url,
};
use vize_l0::FxHashMap;

mod context;
mod observations;
mod requests;
use observations::SourceWitness;
pub(super) type SharedReadiness = Arc<Readiness>;
pub(super) type NotificationOwner = Option<Arc<OwnedNotification>>;
pub(super) fn current(owner: &NotificationOwner) -> bool {
    owner
        .as_ref()
        .map_or_else(context::observer_is_current, |owner| owner.is_current())
}
type Completion = Shared<BoxFuture<'static, Option<SourceWitness>>>;

struct Generation {
    completion: Completion,
    sender: Mutex<Option<oneshot::Sender<Option<SourceWitness>>>>,
    closed: AtomicBool,
    #[cfg(test)]
    finished: std::sync::atomic::AtomicBool,
}
impl Generation {
    fn prepare(&self, witness: Option<SourceWitness>) {
        let sender = self.sender.lock().take();
        if let Some(sender) = sender {
            let _ = sender.send(witness);
        }
    }
}
#[derive(Default)]
pub(super) struct Readiness {
    current: Mutex<FxHashMap<Url, Arc<Generation>>>,
    accepted: Mutex<FxHashMap<Url, Arc<Generation>>>,
    latest: Mutex<Option<Arc<Generation>>>,
    #[cfg(test)]
    reads: std::sync::atomic::AtomicUsize,
}
struct Notification {
    owner: SharedReadiness,
    uri: Url,
    generation: Arc<Generation>,
}
pub(super) struct OwnedNotification {
    owner: SharedReadiness,
    uri: Url,
    generation: Arc<Generation>,
    inherited: bool,
}
pub(super) struct ReadStamp {
    owner: SharedReadiness,
    uri: Url,
    generation: Option<Arc<Generation>>,
}
impl Readiness {
    fn begin(self: &Arc<Self>, uri: Url, closed: bool) -> (Option<Completion>, Notification) {
        let (sender, receiver) = oneshot::channel();
        let generation = Arc::new(Generation {
            completion: receiver
                .map(|result| result.ok().flatten())
                .boxed()
                .shared(),
            sender: Mutex::new(Some(sender)),
            closed: AtomicBool::new(closed),
            #[cfg(test)]
            finished: std::sync::atomic::AtomicBool::new(false),
        });
        let previous = {
            let mut current = self.current.lock();
            let previous = current.insert(uri.clone(), generation.clone());
            // Workspace reads capture this event and the predecessor vector
            // under the same lock order, before the actual future is queued.
            *self.latest.lock() = Some(generation.clone());
            previous.map(|entry| entry.completion.clone())
        };
        (
            previous,
            Notification {
                owner: self.clone(),
                uri,
                generation,
            },
        )
    }
    fn capture_read(self: &Arc<Self>, uri: &Url) -> Arc<ReadStamp> {
        Arc::new(ReadStamp {
            owner: self.clone(),
            uri: uri.clone(),
            generation: self.current.lock().get(uri).cloned(),
        })
    }
    /// The production scope was captured in Service::call, before the bounded
    /// transport queue. Taking latest here could depend on a later unpolled task.
    pub(super) async fn before_read(self: &Arc<Self>, uri: &Url) -> Result<Arc<ReadStamp>> {
        #[cfg(test)]
        self.reads.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let stamp = context::read(self, uri)?.unwrap_or_else(|| self.capture_read(uri));
        if let Some(generation) = &stamp.generation
            && generation.completion.clone().await.is_none()
        {
            return Err(Error::content_modified());
        }
        stamp.check()?;
        Ok(stamp)
    }
    pub(super) fn notification(self: &Arc<Self>) -> Option<Arc<OwnedNotification>> {
        context::notification(self)
    }
}
impl ReadStamp {
    pub(super) fn check(&self) -> Result<()> {
        let current = self.owner.current.lock();
        let matches = match (self.generation.as_ref(), current.get(&self.uri)) {
            (Some(expected), Some(actual)) => Arc::ptr_eq(expected, actual),
            (Some(expected), None) => expected.closed.load(Ordering::Acquire),
            (None, None) => true,
            (None, Some(_)) => false,
        };
        if matches {
            Ok(())
        } else {
            Err(Error::content_modified())
        }
    }
}
impl OwnedNotification {
    /// Raw source mutation has succeeded. Later rejected ingress must not
    /// replace this authority; a real reopen replaces it before any await.
    pub(super) fn accepted(&self) {
        self.owner
            .accepted
            .lock()
            .insert(self.uri.clone(), self.generation.clone());
    }
    pub(super) fn retire_absent_live_owner(&self, documents: &crate::document::DocumentStore) {
        let previous = self
            .owner
            .accepted
            .lock()
            .get(&self.uri)
            .filter(|generation| !generation.closed.load(Ordering::Acquire))
            .cloned();
        if let Some(previous) = previous {
            // A workspace move/delete can orphan the prior LIVE owner. Keep
            // its Arc outside the raw vacancy guard: removing the map entry
            // cannot drop the last owner or wake a task while that guard is held.
            documents.while_uri_absent(&self.uri, || {
                let mut accepted = self.owner.accepted.lock();
                if accepted.get(&self.uri).is_some_and(|current| {
                    Arc::ptr_eq(current, &previous) && !current.closed.load(Ordering::Acquire)
                }) {
                    accepted.remove(&self.uri);
                }
            });
        }
        // A prior CLOSED authority keeps its restoration continuation. Absence
        // does not authorize deleting that accepted close or minting a new one.
    }
    pub(super) fn prepared(&self, documents: &crate::document::DocumentStore) {
        self.generation.prepare(Some(SourceWitness::capture(
            &self.owner,
            documents,
            &self.uri,
        )));
    }
    pub(super) fn unchanged(&self, documents: &crate::document::DocumentStore) {
        // The next actual writer still waits this milestone. This is the
        // inherited accepted source, including a proven orphan/closed fallback,
        // not a later source fetched by a reader after awaiting preparation.
        let witness = SourceWitness::capture(&self.owner, documents, &self.uri);
        self.generation
            .closed
            .store(witness.is_closed(), Ordering::Release);
        self.generation.prepare(self.inherited.then_some(witness));
    }
    pub(super) fn is_current(&self) -> bool {
        self.owner
            .accepted
            .lock()
            .get(&self.uri)
            .is_some_and(|entry| Arc::ptr_eq(entry, &self.generation))
    }
}
impl Notification {
    fn scope(&self, inherited: bool) -> Arc<OwnedNotification> {
        Arc::new(OwnedNotification {
            owner: self.owner.clone(),
            uri: self.uri.clone(),
            generation: self.generation.clone(),
            inherited,
        })
    }
}
impl Drop for Notification {
    fn drop(&mut self) {
        // Only an unprepared generation is failed. An old tail cannot relabel
        // readiness, or remove a distinct queued/reopened generation.
        self.generation.prepare(None);
        #[cfg(test)]
        self.generation
            .finished
            .store(true, std::sync::atomic::Ordering::SeqCst);
        if self.generation.closed.load(Ordering::Acquire) {
            let mut current = self.owner.current.lock();
            if current
                .get(&self.uri)
                .is_some_and(|entry| Arc::ptr_eq(entry, &self.generation))
            {
                current.remove(&self.uri);
            }
            drop(current);
            let mut accepted = self.owner.accepted.lock();
            if accepted
                .get(&self.uri)
                .is_some_and(|entry| Arc::ptr_eq(entry, &self.generation))
            {
                accepted.remove(&self.uri);
            }
        }
    }
}
pub(crate) struct ReadyService<S> {
    inner: S,
    readiness: SharedReadiness,
    documents: crate::document::DocumentStore,
}
pub(crate) fn with_document_readiness(
    service: LspService<MaestroServer>,
) -> ReadyService<LspService<MaestroServer>> {
    let readiness = service.inner().document_readiness.clone();
    let documents = service.inner().state.documents.clone();
    ReadyService {
        inner: service,
        readiness,
        documents,
    }
}
impl<S> Service<Request> for ReadyService<S>
where
    S: Service<Request, Response = Option<Response>> + Send + 'static,
    S::Error: Send + 'static,
    S::Future: Send + 'static,
{
    type Response = S::Response;
    type Error = S::Error;
    type Future = BoxFuture<'static, std::result::Result<Self::Response, Self::Error>>;
    fn poll_ready(
        &mut self,
        context: &mut Context<'_>,
    ) -> Poll<std::result::Result<(), Self::Error>> {
        self.inner.poll_ready(context)
    }
    fn call(&mut self, request: Request) -> Self::Future {
        if request.id().is_none() && request.method() == "$/cancelRequest" {
            // The pinned router invokes even its native cancellation callback
            // lazily. Poll this exact notification once before the four-slot
            // queue: otherwise all slots can wait for a cancellation behind them.
            let mut future = context::run(self.inner.call(request), None).boxed();
            let mut poll = Context::from_waker(futures::task::noop_waker_ref());
            return match std::future::Future::poll(future.as_mut(), &mut poll) {
                Poll::Ready(outcome) => futures::future::ready(outcome).boxed(),
                // Keep the same pinned future and its native outcome if a
                // future service layer needs ordinary asynchronous polling.
                Poll::Pending => future,
            };
        }
        let uri = request
            .params()
            .and_then(|params| params.pointer("/textDocument/uri"))
            .and_then(serde_json::Value::as_str)
            .and_then(|uri| Url::parse(uri).ok());
        let lifecycle = request.id().is_none()
            && matches!(
                request.method(),
                "textDocument/didOpen" | "textDocument/didChange" | "textDocument/didClose"
            );
        let tracked = lifecycle.then(|| uri.clone()).flatten().map(|uri| {
            self.readiness
                .begin(uri, request.method() == "textDocument/didClose")
        });
        let read = if request.id().is_none() && request.method() == "textDocument/didSave" {
            observations::capture(&self.readiness, &self.documents, &request)
        } else {
            requests::capture(&self.readiness, &request)
        };
        let actual = self.inner.call(request);
        async move {
            if let Some((previous, notification)) = tracked {
                let inherited = match previous {
                    Some(previous) => previous.await.is_some(),
                    None => true,
                };
                let scope = notification.scope(inherited);
                // Retain the owner until the full tail ends; readers and next
                // writers are released earlier by its preparation milestone.
                let outcome = context::run(actual, Some(context::Scope::Notification(scope))).await;
                drop(notification);
                outcome
            } else {
                context::run(actual, read).await
            }
        }
        .boxed()
    }
}
#[cfg(all(test, feature = "native"))]
pub(super) mod tests;
