//! # vize_typechecker_client
//!
//! Talks to one running native checker: starts it, sends it the files of a
//! generated project, asks for diagnostics and editor answers, and closes it.
//! Which project to generate is decided elsewhere.

mod diagnosing_configuration;
#[doc(hidden)]
pub mod lsp_client;
#[doc(hidden)]
pub mod project_session;
pub mod protocol;
mod refusal;
#[doc(hidden)]
pub mod session_cache;
#[doc(hidden)]
pub mod worker;

pub use diagnosing_configuration::{DiagnosingConfiguration, DiagnosingSnapshot};
pub use refusal::{NativeVueError, OriginalProgramError};
use vize_corsa::file_uri;
use vize_typechecker_generator::virtual_ts;
