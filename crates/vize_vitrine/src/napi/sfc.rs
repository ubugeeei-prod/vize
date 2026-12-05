//! NAPI bindings for SFC parsing and compilation.
//!
//! FFI boundary code: uses std types for JavaScript interop.
//!
//! Native batch APIs in this module are deliberately split into stats-only and
//! code-returning paths. The stats path can aggregate repeated SFC bodies inside
//! Rust and avoid sending generated JavaScript over the JS/native boundary, while
//! the code path preserves per-file output for Vite/plugin callers.
#![expect(
    clippy::disallowed_types,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_methods,
    reason = "N-API values cross the boundary as std `String`s"
)]
#![expect(
    clippy::disallowed_macros,
    reason = "N-API values cross the boundary as std `String`s"
)]

mod analysis;
mod batch;
mod batch_boundary;
mod batch_helpers;
mod batch_products;
mod batch_results;
mod batch_target_products;
mod batch_targets;
#[cfg(test)]
mod batch_targets_tests;
mod bundler;
mod codegen_options;
mod compile;
mod css;
mod error_details;
mod experimentals;
#[cfg(test)]
mod page_meta_tests;
mod parse;
mod props_destructure;
mod thread_pool;
mod type_projects;
mod type_resolution_batch;
mod types;
mod vue_version;

pub use analysis::*;
pub use batch::*;
pub use batch_results::*;
pub use batch_targets::*;
pub use bundler::*;
pub use compile::*;
pub use css::*;
pub use parse::*;
pub use type_projects::*;
pub use type_resolution_batch::*;
pub use types::*;
