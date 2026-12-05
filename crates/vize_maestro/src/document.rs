//! Document management for the LSP server.
//!
//! This module handles document storage, versioning, and incremental changes.

mod edit_cancel;
mod store;
mod text;

#[cfg(feature = "native")]
pub(crate) use store::CapturedDocumentRevision;
pub use store::{Document, DocumentStore};
pub use text::DocumentText;
