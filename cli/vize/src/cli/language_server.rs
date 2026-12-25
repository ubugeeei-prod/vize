//! The language server a process runs, named by the executables that link one.
//!
//! This library never names the server crate. A linked crate costs the `vize`
//! executable even when no command reaches it: the resident query engine
//! registers its queries from startup constructors, which keep them alive, and
//! the linker keeps the exception tables of every function it drops.

/// Failure of a finished server.
pub type ServeResult = Result<(), Box<dyn std::error::Error + Send + Sync>>;

/// A language server `vize lsp` arguments can start.
pub trait LanguageServer {
    /// The token a `--port` client must present.
    type PairingToken;

    /// The token in `text`, or `None` when nothing but whitespace is there.
    fn pairing_token(text: &str) -> Option<Self::PairingToken>;

    /// Serve stdin and stdout until the client leaves.
    fn serve_stdio() -> ServeResult;

    /// Serve one loopback connection on `port`.
    fn serve_tcp(port: u16, token: Option<Self::PairingToken>) -> ServeResult;
}

/// Define `$name` as the `vize_language_server` server. The calling crate links it.
#[doc(hidden)]
#[macro_export]
macro_rules! maestro_language_server {
    ($name:ident) => {
        struct $name;

        impl $crate::cli::LanguageServer for $name {
            type PairingToken = ::vize_language_server::PairingToken;

            fn pairing_token(text: &str) -> Option<Self::PairingToken> {
                ::vize_language_server::PairingToken::new(text)
            }

            fn serve_stdio() -> $crate::cli::ServeResult {
                ::vize_language_server::serve_blocking()
            }

            fn serve_tcp(port: u16, token: Option<Self::PairingToken>) -> $crate::cli::ServeResult {
                ::vize_language_server::serve_tcp_blocking(port, token)
            }
        }
    };
}
