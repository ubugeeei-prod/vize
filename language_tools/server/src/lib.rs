//! # vize_language_server
//!
//! Maestro - Language Server Protocol implementation for Vize.
//!
//! **Experimental.** Public APIs may change or disappear in any release. See the
//! [Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).
//!
//! ## Name Origin
//!
//! **Maestro** is a master conductor who coordinates an orchestra,
//! bringing together all the instruments in harmony. Similarly,
//! `vize_language_server` orchestrates all the Vize compiler tools to provide
//! a seamless IDE experience through the Language Server Protocol.
//!
//! ## Architecture
//!
//! ```text
//! +------------------------------------------------------------------+
//! |                        vize_language_server (LSP Server)                  |
//! +------------------------------------------------------------------+
//! |                                                                    |
//! |  +--------------------+     +-------------------+                  |
//! |  |   LSP Transport    |     |   Server Core     |                  |
//! |  |   (tower-lsp)      |<--->|   (request/event) |                  |
//! |  +--------------------+     +-------------------+                  |
//! |                                      |                             |
//! |                                      v                             |
//! |  +-----------------------------------------------------------+    |
//! |  |                   Document Store                           |    |
//! |  |  (Rope-based efficient text storage)                       |    |
//! |  +-----------------------------------------------------------+    |
//! |                                      |                             |
//! |                                      v                             |
//! |  +-----------------------------------------------------------+    |
//! |  |                   Virtual Code Layer                       |    |
//! |  |  SFC → Virtual Documents (template.ts, script.ts, css)     |    |
//! |  |  SourceMap for bidirectional position mapping              |    |
//! |  +-----------------------------------------------------------+    |
//! |                                      |                             |
//! |                                      v                             |
//! |  +-----------------------------------------------------------+    |
//! |  |                    Syntax Analysis Layer                   |    |
//! |  |  vize_compiler_sfc | vize_parser | vize_ast            |    |
//! |  +-----------------------------------------------------------+    |
//! +------------------------------------------------------------------+
//! ```
//!
//! ## Features
//!
//! - LSP server implementation for Vue SFC files
//! - Code completion and IntelliSense
//! - Go to definition and references
//! - Hover information
//! - Diagnostics and error reporting
//! - Code actions and quick fixes
//! - Rename refactoring
//! - Document symbols and outline
//!
//! ## Usage
//!
//! ```no_run
//! vize_language_server::serve_blocking().unwrap();
//! ```

mod ast_hooks;
pub mod document;
pub mod ide;
mod logging;
mod loopback_peer;
mod pairing;
pub mod runtime;
pub mod server;
#[cfg(feature = "experimental-source-folding")]
pub mod source_folding;
pub mod source_project;
#[cfg(feature = "experimental-sfc-folding")]
pub mod source_sfc_folding;
#[cfg(test)]
pub(crate) mod test_support;
mod transport_input;
pub mod utils;
pub mod virtual_code;

/// Legacy Vue (v0.10 / v0.11 / v1 / v2) editor / LSP surface. Gated behind the `legacy`
/// feature and dropped from the default Vue 3 build; opt-in only.
#[cfg(feature = "legacy")]
pub mod legacy;

pub use ide::{
    CodeActionService, CodeLensService, CompletionService, DefinitionService, DiagnosticService,
    HoverService, IdeContext, ReferencesService, RenameService, SemanticTokensService,
    SignatureHelpService, TypeService, WorkspaceSymbolsService,
};
pub use pairing::PairingToken;
pub use server::MaestroServer;
pub use virtual_code::{VirtualCodeGenerator, VirtualDocuments};

use futures::future::{Either, select};
use tower_lsp::Server;

/// Start the LSP server using stdio transport.
///
/// This is the main entry point for the language server.
/// It creates a tower-lsp service and starts serving on stdin/stdout.
pub async fn serve() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    // Initialize tracing for logging to file
    logging::init();

    tracing::info!("Starting vize_maestro LSP server");

    let stdin = runtime::threaded_reader("vize-lsp-stdin", std::io::stdin())?;
    let stdout = runtime::threaded_writer("vize-lsp-stdout", std::io::stdout())?;

    serve_transport(stdin, stdout).await;

    Ok(())
}

/// Stack reserved for the thread that runs request handlers. Handlers parse
/// and walk authored sources whose nesting the user does not bound; the
/// reservation is address space, and only the pages a request touches are
/// committed.
pub(crate) const SERVER_THREAD_STACK_BYTES: usize = 64 * 1024 * 1024;

type ServeResult = Result<(), Box<dyn std::error::Error + Send + Sync>>;

/// Run `serve` to completion on a thread with [`SERVER_THREAD_STACK_BYTES`].
fn block_on_server_thread(
    name: &str,
    serve: impl FnOnce() -> ServeResult + Send + 'static,
) -> ServeResult {
    let handle = std::thread::Builder::new()
        .name(name.into())
        .stack_size(SERVER_THREAD_STACK_BYTES)
        .spawn(serve)?;
    match handle.join() {
        Ok(result) => result,
        Err(panic) => std::panic::resume_unwind(panic),
    }
}

/// Start the stdio LSP server and block until it stops.
pub fn serve_blocking() -> ServeResult {
    block_on_server_thread("vize-lsp", || runtime::block_on(serve()))
}

/// Start the LSP server on a TCP socket bound to loopback.
///
/// With a `token`, only a connection whose first message is an `initialize`
/// carrying it as `initializationOptions.vizeToken` is served; see
/// [`PairingToken`].
pub async fn serve_tcp(
    port: u16,
    token: Option<PairingToken>,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    use std::io::Read;
    use std::net::TcpListener;

    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .with_ansi(false)
        .log_internal_errors(false)
        .init();

    tracing::info!("Starting vize_maestro LSP server on port {}", port);

    let addr = vize_shared_lib::cstr!("127.0.0.1:{port}");
    let listener = TcpListener::bind(addr.as_str())?;
    tracing::info!("Listening on 127.0.0.1:{}", port);

    let (stream, addr, opening) = pairing::accept_client(&listener, token.as_ref()).await?;
    tracing::info!("Accepted connection from {}", addr);

    let _ = stream.set_nodelay(true);
    let input = std::io::Cursor::new(opening).chain(stream.try_clone()?);
    let read = runtime::threaded_reader("vize-lsp-tcp-read", input)?;
    let write = runtime::threaded_writer("vize-lsp-tcp-write", stream)?;

    serve_transport(read, write).await;

    Ok(())
}

/// Start the TCP LSP server and block until it stops.
pub fn serve_tcp_blocking(port: u16, token: Option<PairingToken>) -> ServeResult {
    block_on_server_thread("vize-lsp", move || {
        runtime::block_on(serve_tcp(port, token))
    })
}

async fn serve_transport<I, O>(read: I, write: O)
where
    I: futures::io::AsyncRead + Unpin,
    O: futures::io::AsyncWrite,
{
    let (service, socket) = server::build_lsp_service();
    #[cfg(feature = "native")]
    let _exit_storage = service.inner().exit_storage_lease();
    // Declared before the transport: cancellation is safe only after its future
    // and response dispatcher have been dropped, not merely on LSP shutdown.
    #[cfg(feature = "native")]
    let _configuration_termination = service.inner().configuration_watch_transport_lease();
    #[cfg(feature = "experimental-source-navigation")]
    let _module_termination = service.inner().module_link_transport_lease();
    #[cfg(feature = "experimental-source-navigation")]
    let read = server::ModuleLinkInput::new(read, service.inner().module_link_transport_lease());
    let (read, input_termination) = transport_input::observe(read);
    let (service, exit_notification) = server::with_exit_signal(service);
    let transport = Server::new(read, write, socket).serve(service);

    let termination = select(Box::pin(exit_notification), Box::pin(input_termination));
    match select(Box::pin(transport), Box::pin(termination)).await {
        Either::Left(_) => {}
        Either::Right((Either::Left(_), transport)) => {
            tracing::info!("LSP exit notification handled; stopping transport");
            drop(transport);
        }
        Either::Right((Either::Right(_), transport)) => {
            tracing::info!("LSP input ended; cancelling in-flight transport work");
            drop(transport);
        }
    }
}
