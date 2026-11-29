//! Per-document notification completion precedes dependent cached-fact reads.
#![expect(
    clippy::disallowed_types,
    reason = "transport-owned completion futures retain shared document generations"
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

pub(super) type SharedReadiness = Arc<Readiness>;
type Completion = Shared<BoxFuture<'static, bool>>;

struct Generation {
    completion: Completion,
    closed: bool,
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
    sender: Option<oneshot::Sender<bool>>,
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
            closed,
        });
        let previous = self
            .current
            .lock()
            .insert(uri.clone(), generation.clone())
            .map(|previous| previous.completion.clone());
        (
            previous,
            Notification {
                owner: self.clone(),
                uri,
                generation,
                sender: Some(sender),
            },
        )
    }

    /// Capture at request entry, never chase a later generation into the
    /// transport's bounded concurrency queue. Supersession is ContentModified.
    pub(super) async fn before_read(self: &Arc<Self>, uri: &Url) -> Result<ReadStamp> {
        #[cfg(test)]
        self.reads.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let generation = self.current.lock().get(uri).cloned();
        let stamp = ReadStamp {
            owner: self.clone(),
            uri: uri.clone(),
            generation,
        };
        if let Some(generation) = &stamp.generation {
            if !generation.completion.clone().await {
                return Err(Error::content_modified());
            }
        }
        stamp.check()?;
        Ok(stamp)
    }
}

impl ReadStamp {
    pub(super) fn check(&self) -> Result<()> {
        let current = self.owner.current.lock();
        let matches = match (self.generation.as_ref(), current.get(&self.uri)) {
            (Some(expected), Some(actual)) => Arc::ptr_eq(expected, actual),
            // Completed closes release their map entry. No live document is
            // left to wait for; the existing reader supplies its closed answer.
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

impl Notification {
    fn finish(&mut self, completed: bool) {
        if self.generation.closed {
            let mut current = self.owner.current.lock();
            if current
                .get(&self.uri)
                .is_some_and(|entry| Arc::ptr_eq(entry, &self.generation))
            {
                current.remove(&self.uri);
            }
        }
        if let Some(sender) = self.sender.take() {
            let _ = sender.send(completed);
        }
    }
}

impl Drop for Notification {
    fn drop(&mut self) {
        // An abandoned handler cannot leave a permanently pending reader or
        // relabel incomplete preparation as a completed generation.
        self.finish(false);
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
        let notification = request.id().is_none()
            && matches!(
                request.method(),
                "textDocument/didOpen" | "textDocument/didChange" | "textDocument/didClose"
            );
        let uri = notification
            .then(|| {
                request
                    .params()
                    .and_then(|params| params.pointer("/textDocument/uri"))
                    .and_then(serde_json::Value::as_str)
                    .and_then(|uri| Url::parse(uri).ok())
            })
            .flatten();
        let tracked = uri.map(|uri| {
            self.readiness
                .begin(uri, request.method() == "textDocument/didClose")
        });
        let actual = self.inner.call(request);
        async move {
            if let Some((previous, mut notification)) = tracked {
                if let Some(previous) = previous {
                    let _ = previous.await;
                }
                let outcome = actual.await;
                notification.finish(outcome.is_ok());
                outcome
            } else {
                actual.await
            }
        }
        .boxed()
    }
}

#[cfg(all(test, feature = "native"))]
pub(super) mod tests;
