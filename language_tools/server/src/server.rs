//! LSP server implementation.
//!
//! This module contains the core LSP server using tower-lsp.

use std::{
    future::Future,
    task::{Context, Poll},
};

use futures::{FutureExt, StreamExt, channel::mpsc, future::BoxFuture};
use tower::Service;
use tower_lsp::jsonrpc::{Request, Response};

mod annotations;
mod auto_insert;
mod capabilities;
mod client_capabilities;
mod code_actions;
mod diagnostic_publishing;
mod document_changes;
mod document_structure;
mod format;
mod handlers;
mod helpers;
mod importers;
#[cfg(feature = "native")]
mod initial_diagnostics;
#[cfg(feature = "retained-program")]
mod intrinsic_hover;
#[cfg(feature = "retained-program")]
mod linked_editing;
#[cfg(feature = "experimental-source-navigation")]
mod module_input;
#[cfg(feature = "experimental-source-navigation")]
mod module_target;
#[cfg(feature = "experimental-source-navigation")]
mod native_navigation;
mod native_requests;
mod open_document;
mod project_contexts;
mod semantic_tokens;
mod state;
#[cfg(test)]
mod transport_tests;
mod workspace_files;
mod workspace_folder_events;
mod workspace_symbols;

pub use capabilities::server_capabilities;
#[cfg(feature = "experimental-source-navigation")]
pub(crate) use module_input::ModuleLinkInput;
#[cfg(feature = "experimental-source-navigation")]
pub(crate) use module_target::{
    ModuleTargetError, PhysicalTargets, TargetPolicy, WatcherCoverageError,
};
#[cfg(feature = "native")]
pub use state::BatchTypeCheckCache;
#[cfg(feature = "native")]
pub(crate) use state::CorsaRequestStamp;
#[cfg(feature = "native")]
pub(crate) use state::ExitStorageLease;
#[cfg(feature = "native")]
pub(crate) use state::NuxtTemplateNames;
pub use state::{LspFeatureConfig, ServerState};
#[cfg(feature = "experimental-source-navigation")]
pub(crate) use state::{
    ModuleLinkContext, ModuleLinkContextError, ModuleLinkRetirement, ModuleLinkTerminationLease,
};
#[cfg(feature = "experimental-source-navigation")]
pub(crate) use state::{ModuleTargetGateError, ModuleTargetStamp};
#[cfg(feature = "retained-program")]
pub(crate) use state::{
    NativeLinkedNamesRoute, NativeLinkedNamesTicket, NativeNamesConfigurationError,
    NativeNamesParserTicket, NativeNamesSettings,
};
#[cfg(feature = "native")]
pub use workspace_files::config_watchers::TransportLease as ConfigurationWatchTransportLease;

use tower_lsp::{Client, ClientSocket, LspService};

use crate::document::DocumentStore;

#[cfg(feature = "native")]
#[expect(
    clippy::disallowed_types,
    reason = "foreground document views retain the same root watch controller"
)]
type ConfigurationWatchControl = std::sync::Arc<workspace_files::config_watchers::Control>;

/// The Maestro LSP server.
pub struct MaestroServer {
    /// LSP client for sending notifications
    client: Client,
    /// Server state
    #[expect(
        clippy::disallowed_types,
        reason = "the diagnostics worker and optional native navigation retain the same real server owner"
    )]
    state: std::sync::Arc<ServerState>,
    #[cfg(feature = "retained-program")]
    #[expect(
        clippy::disallowed_types,
        reason = "request views retain the same navigation owner"
    )]
    navigation:
        Option<std::sync::Arc<crate::source_project::navigation::NativeNavigationProject<'static>>>,
    // Only the foreground owns termination. Diagnostic Self instances have None.
    #[cfg(feature = "experimental-source-navigation")]
    module_link_termination: Option<ModuleLinkTerminationLease>,
    /// Single background lane for type-diagnostic work scheduled by document
    /// opens and edits. Keeping the sender on the foreground server lets the
    /// worker own the same client and state without spawning one thread per
    /// document.
    #[cfg(feature = "native")]
    initial_diagnostics: Option<initial_diagnostics::InitialDiagnosticsScheduler>,
    /// Registration ACKs run independently of document requests and diagnostics.
    #[cfg(feature = "native")]
    configuration_watchers: Option<ConfigurationWatchControl>,
    /// Explicit checked-root receipt carried only by a single operation view.
    #[cfg(feature = "native")]
    configuration_admission: project_contexts::ConfigurationAdmissionReceipt,
}

impl MaestroServer {
    /// Create a new Maestro server instance.
    #[expect(
        clippy::disallowed_types,
        reason = "the diagnostics worker and optional native navigation share the live server state"
    )]
    pub fn new(client: Client) -> Self {
        let state = std::sync::Arc::new(ServerState::new());

        #[cfg(feature = "native")]
        let initial_diagnostics = {
            // The worker must not retain another sender, otherwise dropping the
            // foreground server could never close its queue.
            let worker = Self::diagnostic_worker(client.clone(), state.clone());
            Some(initial_diagnostics::InitialDiagnosticsScheduler::new(
                worker,
            ))
        };

        #[cfg(feature = "retained-program")]
        let navigation = Some(std::sync::Arc::new(
            crate::source_project::navigation::NativeNavigationProject::new(
                crate::source_project::SourceQueryProject::new_server(state.clone()),
            ),
        ));

        #[cfg(feature = "experimental-source-navigation")]
        let module_link_termination = Some(ModuleLinkTerminationLease::new(
            &state,
            ModuleLinkRetirement::ForegroundDropped,
        ));

        Self {
            client,
            state,
            #[cfg(feature = "native")]
            initial_diagnostics,
            #[cfg(feature = "native")]
            configuration_watchers: Some(ConfigurationWatchControl::new(Default::default())),
            #[cfg(feature = "native")]
            configuration_admission: Default::default(),
            #[cfg(feature = "retained-program")]
            navigation,
            #[cfg(feature = "experimental-source-navigation")]
            module_link_termination,
        }
    }

    /// Get the document store.
    pub fn documents(&self) -> &DocumentStore {
        &self.state.documents
    }

    async fn finish_shutdown(&self) -> tower_lsp::jsonrpc::Result<()> {
        #[cfg(feature = "native")]
        if let Some(watchers) = &self.configuration_watchers {
            watchers.shutdown();
        }
        #[cfg(feature = "native")]
        let compilers = self.state.shutdown_project_contexts().await;
        #[cfg(feature = "retained-program")]
        if let Some(navigation) = &self.navigation {
            navigation.retire();
        }
        #[cfg(feature = "experimental-source-navigation")]
        {
            self.state
                .retire_module_links(ModuleLinkRetirement::Shutdown);
        }
        #[cfg(feature = "native")]
        if let Err(error) = compilers {
            tracing::warn!("compiler shutdown failed: {error}");
            return Err(tower_lsp::jsonrpc::Error::internal_error());
        }
        Ok(())
    }

    #[cfg(feature = "native")]
    #[expect(
        clippy::disallowed_types,
        reason = "the actual diagnostics worker retains the foreground state"
    )]
    fn diagnostic_worker(client: Client, state: std::sync::Arc<ServerState>) -> Self {
        Self {
            client,
            state,
            initial_diagnostics: None,
            configuration_watchers: None,
            configuration_admission: Default::default(),
            #[cfg(feature = "retained-program")]
            navigation: None,
            #[cfg(feature = "experimental-source-navigation")]
            module_link_termination: None,
        }
    }

    /// Own the configuration-watch RPC lifetime for a custom LSP transport.
    ///
    /// Keep the returned lease until the entire transport future is completed or
    /// dropped, so no buffered client ACK can still dispatch. LSP shutdown and
    /// dropping the server owner alone do not terminate the response transport.
    /// Returns `None` once the shared root lease was acquired, or without a controller.
    /// Without a lease, an issued request remains retained until its ACK.
    /// The built-in stdio and TCP transports acquire this lease automatically.
    ///
    /// ```no_run
    /// async fn embedded<I, O>(read: I, write: O)
    /// where
    ///     I: futures::io::AsyncRead + Unpin,
    ///     O: futures::io::AsyncWrite,
    /// {
    ///     let (service, socket) = tower_lsp::LspService::new(vize_language_server::MaestroServer::new);
    ///     let lease = service.inner().configuration_watch_transport_lease();
    ///     tower_lsp::Server::new(read, write, socket).serve(service).await;
    ///     drop(lease);
    /// }
    /// ```
    #[cfg(feature = "native")]
    pub fn configuration_watch_transport_lease(&self) -> Option<ConfigurationWatchTransportLease> {
        self.configuration_watchers
            .as_ref()
            .and_then(|watchers| watchers.transport_lease())
    }

    /// Keep this until the transport has stopped: detached workers can hold the
    /// server state past that point, so its destructors may never run.
    #[cfg(feature = "native")]
    pub(crate) fn exit_storage_lease(&self) -> ExitStorageLease {
        self.state.exit_storage_lease()
    }

    #[cfg(feature = "experimental-source-navigation")]
    pub(crate) fn module_link_transport_lease(&self) -> Option<ModuleLinkTerminationLease> {
        self.module_link_termination
            .as_ref()
            .map(|lease| lease.for_transport())
    }
}

/// Build the language service, including Volar's private automatic-insertion
/// request. `LanguageServer` cannot declare custom methods, so every transport
/// must use this builder rather than `LspService::new`.
pub(crate) fn build_lsp_service() -> (LspService<MaestroServer>, ClientSocket) {
    let builder = LspService::build(MaestroServer::new)
        .custom_method(auto_insert::AUTO_INSERT_METHOD, MaestroServer::auto_insert);
    #[cfg(feature = "experimental-source-navigation")]
    let builder = builder
        .custom_method(
            native_navigation::DEFINITION_METHOD,
            MaestroServer::native_definition,
        )
        .custom_method(
            native_navigation::REFERENCES_METHOD,
            MaestroServer::native_references,
        )
        .custom_method(
            native_navigation::TEMPLATE_DEFINITION_METHOD,
            MaestroServer::native_template_definition,
        )
        .custom_method(
            native_navigation::TEMPLATE_REFERENCES_METHOD,
            MaestroServer::native_template_references,
        )
        .custom_method(
            native_navigation::HIGHLIGHTS_METHOD,
            MaestroServer::native_highlights,
        )
        .custom_method(
            native_navigation::TEMPLATE_HIGHLIGHTS_METHOD,
            MaestroServer::native_template_highlights,
        )
        .custom_method(
            native_navigation::MODULE_LINKS_METHOD,
            MaestroServer::native_module_document_links,
        );
    builder.finish()
}

/// Transport adapter that reports when the LSP `exit` notification has been
/// fully handled. `tower-lsp` stops accepting requests after `exit`, but its
/// transport continues waiting for stdin EOF. Editors keep that pipe open
/// while waiting for the child to terminate, so the process would otherwise
/// deadlock with its client.
pub(crate) struct ExitAwareService<S> {
    inner: S,
    exit_sender: mpsc::UnboundedSender<()>,
}

pub(crate) fn with_exit_signal<S>(
    inner: S,
) -> (ExitAwareService<S>, impl Future<Output = ()> + Send) {
    let (exit_sender, mut exit_receiver) = mpsc::unbounded();
    (ExitAwareService { inner, exit_sender }, async move {
        let _ = exit_receiver.next().await;
    })
}

impl<S> Service<Request> for ExitAwareService<S>
where
    S: Service<Request, Response = Option<Response>> + Send + 'static,
    S::Error: Send + 'static,
    S::Future: Send + 'static,
{
    type Response = S::Response;
    type Error = S::Error;
    type Future = BoxFuture<'static, Result<Self::Response, Self::Error>>;

    fn poll_ready(&mut self, context: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        self.inner.poll_ready(context)
    }

    fn call(&mut self, request: Request) -> Self::Future {
        // LSP reserves $/ methods for implementation-dependent notifications.
        // Requests still require MethodNotFound; tower-lsp 0.20 otherwise
        // suppresses that response and leaves the client's request pending.
        if request.method().starts_with("$/")
            && let Some(id) = request.id().cloned()
        {
            let response = Response::from_error(id, tower_lsp::jsonrpc::Error::method_not_found());
            return async move { Ok(Some(response)) }.boxed();
        }

        // Eglot represents the absent parameters of these unit-valued LSP
        // methods as JSON null. Keep tower-lsp's lifecycle handlers while
        // accepting that equivalent representation at the transport boundary.
        let request = if matches!(request.method(), "shutdown" | "exit")
            && request.params().is_some_and(serde_json::Value::is_null)
        {
            let (method, id, _) = request.into_parts();
            let builder = Request::build(method);
            match id {
                Some(id) => builder.id(id).finish(),
                None => builder.finish(),
            }
        } else {
            request
        };
        let is_exit = request.method() == "exit";
        let response = self.inner.call(request);
        let exit_sender = self.exit_sender.clone();

        async move {
            let result = response.await;
            if is_exit {
                let _ = exit_sender.unbounded_send(());
            }
            result
        }
        .boxed()
    }
}

#[cfg(feature = "experimental-declaration-products")]
pub use state::{DeclarationToolProducts, DeclarationToolRefusal};
