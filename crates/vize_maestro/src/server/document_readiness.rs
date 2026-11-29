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
    sync::Arc,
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
pub(super) type SharedReadiness = Arc<Readiness>;
pub(super) type NotificationOwner = Option<Arc<OwnedNotification>>;
pub(super) fn current(owner: &NotificationOwner) -> bool {
    owner.as_ref().is_none_or(|owner| owner.is_current())
}
type Completion = Shared<BoxFuture<'static, bool>>;

struct Generation {
    completion: Completion,
    sender: Mutex<Option<oneshot::Sender<bool>>>,
    closed: bool,
    #[cfg(test)]
    finished: std::sync::atomic::AtomicBool,
}
impl Generation {
    fn prepare(&self, ready: bool) {
        let sender = self.sender.lock().take();
        if let Some(sender) = sender {
            let _ = sender.send(ready);
        }
    }
}
#[derive(Default)]
pub(super) struct Readiness {
    current: Mutex<FxHashMap<Url, Arc<Generation>>>,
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
                .map(|result| result.unwrap_or(false))
                .boxed()
                .shared(),
            sender: Mutex::new(Some(sender)),
            closed,
            #[cfg(test)]
            finished: std::sync::atomic::AtomicBool::new(false),
        });
        let previous = self
            .current
            .lock()
            .insert(uri.clone(), generation.clone())
            .map(|entry| entry.completion.clone());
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
        if let Some(generation) = &stamp.generation {
            if !generation.completion.clone().await {
                return Err(Error::content_modified());
            }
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
            (Some(expected), None) => expected.closed,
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
    pub(super) fn prepared(&self) {
        self.generation.prepare(true);
    }
    pub(super) fn unchanged(&self) {
        self.generation.prepare(self.inherited);
    }
    pub(super) fn is_current(&self) -> bool {
        self.owner
            .current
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
        self.generation.prepare(false);
        #[cfg(test)]
        self.generation
            .finished
            .store(true, std::sync::atomic::Ordering::SeqCst);
        if self.generation.closed {
            let mut current = self.owner.current.lock();
            if current
                .get(&self.uri)
                .is_some_and(|entry| Arc::ptr_eq(entry, &self.generation))
            {
                current.remove(&self.uri);
            }
        }
    }
}
pub(crate) struct ReadyService<S> {
    inner: S,
    readiness: SharedReadiness,
}
pub(crate) fn with_document_readiness(
    service: LspService<MaestroServer>,
) -> ReadyService<LspService<MaestroServer>> {
    let readiness = service.inner().document_readiness.clone();
    ReadyService {
        inner: service,
        readiness,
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
        let read = (request.id().is_some() && request.method() == "textDocument/codeLens")
            .then(|| uri.as_ref().map(|uri| self.readiness.capture_read(uri)))
            .flatten();
        let actual = self.inner.call(request);
        async move {
            if let Some((previous, notification)) = tracked {
                let inherited = match previous {
                    Some(previous) => previous.await,
                    None => true,
                };
                let scope = notification.scope(inherited);
                // Retain the owner until the full tail ends; readers and next
                // writers are released earlier by its preparation milestone.
                let outcome = context::run(actual, Some(context::Scope::Notification(scope))).await;
                drop(notification);
                outcome
            } else {
                context::run(actual, read.map(context::Scope::Read)).await
            }
        }
        .boxed()
    }
}
#[cfg(all(test, feature = "native"))]
pub(super) mod tests;
