//! # vize_corsa
//!
//! What every Vize tool shares about the native TypeScript checker: which
//! executable a project uses, which API it speaks, how its requests are
//! measured, and how its failures read.

pub mod api_mode;
pub mod error;
pub mod file_delta;
pub mod file_uri;
pub mod lsp;
#[doc(hidden)]
pub mod preparation_trace;
pub mod profile;
pub mod resolver;
pub mod storage_root;

pub use error::{CorsaError, CorsaNotFoundError, CorsaResult, PackageManager};
