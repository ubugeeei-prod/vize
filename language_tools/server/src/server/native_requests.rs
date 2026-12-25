//! Keep native open/query/map sequences together while the executor can yield.

use std::future::Future;
use tower_lsp::jsonrpc::Error;
use tower_lsp::jsonrpc::Result;

use super::MaestroServer;

/// The stamp belongs to the final actual transaction, never a later observation.
struct NativeResponse<T> {
    value: T,
    #[cfg(feature = "native")]
    stamp: Option<super::state::CorsaRequestStamp>,
    #[cfg(feature = "native")]
    prepared: bool,
}

impl super::project_contexts::DocumentServer<'_> {
    /// Preserve native transaction/cancellation ordering, then refuse the whole
    /// reply if authored coordinates became stale during admission or native work.
    async fn authored_request<T>(
        &self,
        request: impl Future<Output = Result<NativeResponse<T>>>,
    ) -> Result<T> {
        let response = self.authored_response(request.await)?;
        #[cfg(feature = "native")]
        if let Some(stamp) = response.stamp {
            self.release_foreground_open(stamp, response.prepared);
        }
        Ok(response.value)
    }

    /// Only completed answers pass this boundary. A local probe returning no
    /// answer must retain the native transaction's existing ordering.
    pub(super) fn authored_response<T>(&self, result: Result<T>) -> Result<T> {
        #[cfg(feature = "native")]
        if !self.authored_revision_is_current() {
            return Err(Error::content_modified());
        }
        result
    }

    pub(super) async fn native_request<T>(
        &self,
        request: impl Future<Output = Result<T>>,
    ) -> Result<T> {
        self.authored_request(MaestroServer::native_request_receipted(
            self,
            request,
            self.foreground_preparation().map(|(_, prepared)| prepared),
        ))
        .await
    }

    pub(super) async fn workspace_native_request<T, F, Fut>(&self, request: F) -> Result<T>
    where
        F: Fn() -> Fut,
        Fut: Future<Output = Result<T>>,
    {
        self.authored_response(MaestroServer::workspace_native_request(self, request).await)
    }
}

impl MaestroServer {
    /// Source-local answers never touch the backend or borrow its transaction.
    /// Retain the same source/config freshness boundary around their sync work.
    pub(super) fn local_request<T>(&self, request: impl FnOnce() -> Result<T>) -> Result<T> {
        #[cfg(feature = "native")]
        let stamp = self.state.corsa_request_stamp();
        #[cfg(feature = "native")]
        if !stamp.is_current(&self.state) {
            return Err(Error::content_modified());
        }
        let response = request();
        #[cfg(feature = "native")]
        if !stamp.is_current(&self.state) {
            return Err(Error::content_modified());
        }
        response
    }

    /// Bulk requests do not borrow the retired primary's Corsa transaction.
    /// Each native owner acquires its own scope; the aggregate also refuses
    /// results if any routing policy or shared authored buffer changed.
    #[cfg(feature = "native")]
    pub(super) async fn project_request<T>(
        &self,
        request: impl Future<Output = Result<T>>,
    ) -> Result<T> {
        if self.state.project_routing_shutting_down() {
            return Err(Error::content_modified());
        }
        let generation = self
            .state
            .stable_project_routing_generation()
            .ok_or_else(Error::content_modified)?;
        let documents = self
            .state
            .documents
            .stable_revision()
            .ok_or_else(Error::content_modified)?;
        let result = request.await;
        if self.state.project_routing_shutting_down()
            || self.state.stable_project_routing_generation() != Some(generation)
            || self.state.documents.stable_revision() != Some(documents)
        {
            return Err(Error::content_modified());
        }
        result
    }

    pub(super) async fn native_request<T>(
        &self,
        request: impl Future<Output = Result<T>>,
    ) -> Result<T> {
        self.native_request_receipted(request, None)
            .await
            .map(|response| response.value)
    }

    async fn native_request_receipted<T>(
        &self,
        request: impl Future<Output = Result<T>>,
        preparation: Option<&std::sync::atomic::AtomicBool>,
    ) -> Result<NativeResponse<T>> {
        self.cancel_on_edit(self.native_request_admitted(request, preparation))
            .await
    }

    /// An edit makes every pending reply stale, so stop its work right away.
    async fn cancel_on_edit<T>(&self, request: impl Future<Output = Result<T>>) -> Result<T> {
        self.state
            .documents
            .until_edited(request)
            .await
            .unwrap_or_else(|| Err(Error::content_modified()))
    }

    async fn native_request_admitted<T>(
        &self,
        request: impl Future<Output = Result<T>>,
        preparation: Option<&std::sync::atomic::AtomicBool>,
    ) -> Result<NativeResponse<T>> {
        #[cfg(feature = "native")]
        if self.state.project_context_retired() {
            return Err(Error::content_modified());
        }
        #[cfg(feature = "native")]
        let scope = if self.state.is_lsp_typecheck_enabled() {
            Some(self.state.corsa_request_scope().await)
        } else {
            None
        };
        #[cfg(feature = "native")]
        let preparation = scope.as_ref().and(preparation);
        #[cfg(feature = "native")]
        if let Some(prepared) = preparation {
            prepared.store(false, std::sync::atomic::Ordering::Release);
        }
        #[cfg(not(feature = "native"))]
        let _ = preparation;
        let reply = request.await;
        #[cfg(feature = "native")]
        if self.state.project_context_retired() {
            return Err(Error::content_modified());
        }
        #[cfg(feature = "native")]
        if let Some(scope) = scope.as_ref()
            && !scope.is_current()
        {
            scope.trace_refusal();
            return Err(Error::content_modified());
        }
        #[cfg(feature = "native")]
        let stamp = scope.as_ref().map(|scope| scope.stamp());
        #[cfg(feature = "native")]
        let prepared = preparation
            .is_some_and(|prepared| prepared.swap(false, std::sync::atomic::Ordering::AcqRel));
        #[cfg(feature = "native")]
        drop(scope);
        reply.map(|value| NativeResponse {
            value,
            #[cfg(feature = "native")]
            stamp,
            #[cfg(feature = "native")]
            prepared,
        })
    }
}

impl MaestroServer {
    /// Run a request that may open the whole workspace. Building that
    /// projection inside the native transaction keeps every other native
    /// request waiting, so the first attempt gives the transaction back as
    /// soon as it needs an unprepared projection; the projection is built on
    /// its own thread and the request starts over inside a new transaction.
    /// The second attempt never defers, so a request always completes.
    pub(super) async fn workspace_native_request<T, F, Fut>(&self, request: F) -> Result<T>
    where
        F: Fn() -> Fut,
        Fut: Future<Output = Result<T>>,
    {
        self.cancel_on_edit(self.workspace_native_request_admitted(request))
            .await
    }

    async fn workspace_native_request_admitted<T, F, Fut>(&self, request: F) -> Result<T>
    where
        F: Fn() -> Fut,
        Fut: Future<Output = Result<T>>,
    {
        #[cfg(feature = "native")]
        if self.state.project_context_retired() {
            return Err(Error::content_modified());
        }
        #[cfg(feature = "native")]
        if self.state.is_lsp_typecheck_enabled() && !inline_workspace_build() {
            let scope = self.state.corsa_request_scope().await;
            let armed = self.state.workspace_preparation.arm();
            let first = {
                let mut attempt = std::pin::pin!(request());
                std::future::poll_fn(|cx| {
                    if let std::task::Poll::Ready(reply) = attempt.as_mut().poll(cx) {
                        return std::task::Poll::Ready(Ok(reply));
                    }
                    match self.state.workspace_preparation.take() {
                        Some(preparation) => std::task::Poll::Ready(Err(preparation)),
                        None => std::task::Poll::Pending,
                    }
                })
                .await
            };
            drop(armed);
            match first {
                Ok(reply) => {
                    if self.state.project_context_retired() {
                        return Err(Error::content_modified());
                    }
                    if !scope.is_current() {
                        scope.trace_refusal();
                        return Err(Error::content_modified());
                    }
                    return reply;
                }
                Err(preparation) => {
                    drop(scope);
                    preparation.await;
                }
            }
        }
        self.native_request_admitted(request(), None)
            .await
            .map(|response| response.value)
    }
}

/// Operators can keep workspace projections on the request thread.
#[cfg(feature = "native")]
fn inline_workspace_build() -> bool {
    static INLINE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *INLINE.get_or_init(|| {
        std::env::var_os("VIZE_LSP_INLINE_WORKSPACE_BUILD").as_deref()
            == Some(std::ffi::OsStr::new("1"))
    })
}

/// The real editor fixture opts into failure provenance; ordinary requests
/// never consult this flag unless a complete result has already been refused.
#[cfg(feature = "native")]
pub(super) fn trace_enabled() -> bool {
    static ENABLED: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *ENABLED.get_or_init(|| {
        std::env::var_os("VIZE_LSP_TRACE_NATIVE_SCOPE").as_deref()
            == Some(std::ffi::OsStr::new("1"))
    })
}

#[cfg(feature = "native")]
pub(super) fn trace_watched_file_events(
    params: &tower_lsp::lsp_types::DidChangeWatchedFilesParams,
) {
    if trace_enabled() {
        tracing::info!(
            target: "vize_language_server::server::workspace_files",
            changes = ?params.changes,
            "incoming watched file events"
        );
    }
}

#[cfg(all(test, feature = "native"))]
mod tests;

#[cfg(all(test, feature = "native"))]
mod workspace_tests;
