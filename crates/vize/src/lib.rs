//! # Vize
//!
//! High-performance Vue.js toolchain written in Rust.
//!
//! This crate re-exports all Vize sub-crates for unified documentation.
//!
//! ## Crates
//!
//! - [`carton`] - Shared allocator, string, hash, and utility types
//! - [`relief`] - Vue template AST, errors, and compiler options
//! - [`armature`] - Vue template tokenizer and parser
//! - [`atelier_core`] - Core template compiler infrastructure
//! - [`atelier_dom`] - DOM mode template compiler
//! - [`atelier_vapor`] - Vapor mode template compiler
//! - [`atelier_sfc`] - Single File Component (SFC) parser and compiler
//! - [`glyph`] - Vue SFC formatter
//! - [`patina`] - Vue SFC linter
//! - [`canon`] - Vue-aware type checking and virtual TS generation
//! - [`musea`] - Musea art parsing and documentation core
//! - [`maestro`] - Language Server Protocol (LSP) implementation

extern crate alloc;

pub mod render;
/// Shared project-selection sessions for native and CLI SFC compilation.
#[doc(hidden)]
pub mod type_projects;

/// Original style requests evaluated by the project's own upstream preprocessor.
#[cfg(feature = "original-upstream-styles")]
pub mod upstream_style;

mod commands;
mod config;
mod profile_support;

/// Native content-mapper executable entrypoint using the shared protocol server.
#[doc(hidden)]
pub fn run_content_mapper_from_env() {
    commands::content_mapper::run_from_env();
}

/// Ordered lint-plan resolution and provenance for inspector consumers.
pub mod lint_plan;

/// Shared native CLI entrypoint.
pub mod cli;

/// Format one source text with `vize fmt`'s configuration and file policies.
#[cfg(feature = "glyph")]
pub mod format_api {
    pub use crate::commands::fmt::source_api::{FormatConfig, FormatSettings, format_source};
}

/// Failure-safe source replacement shared with the native bindings.
pub mod source_write {
    pub use crate::commands::atomic_write::atomic_write;
}

/// Headless performance harness for the interactive Doctor workspace.
#[cfg(feature = "profiling")]
#[doc(hidden)]
pub use crate::commands::doctor::DoctorTuiBenchmark;

/// Shared allocator, string, hash, and utility types.
pub use vize_l0 as carton;

/// Vue template AST, errors, and compiler options.
pub use vize_relief as relief;

/// Vue template tokenizer and parser.
pub use vize_armature as armature;

/// Core template compiler infrastructure.
pub use vize_atelier_core as atelier_core;

/// DOM mode template compiler.
pub use vize_atelier_dom as atelier_dom;

/// Vapor mode template compiler.
pub use vize_atelier_vapor as atelier_vapor;

/// Single File Component (SFC) parser and compiler.
pub use vize_atelier_sfc as atelier_sfc;

/// Vue SFC formatter.
#[cfg(feature = "glyph")]
pub use vize_glyph as glyph;

/// Vue SFC linter.
pub use vize_patina as patina;

/// Vue-aware type checking and virtual TS generation.
pub use vize_canon as canon;

/// Musea art parsing and documentation core.
pub use vize_musea as musea;

/// Language Server Protocol (LSP) implementation.
#[cfg(feature = "maestro")]
pub use vize_maestro as maestro;

/// Compose SDK record batches with the component facts used by Doctor.
#[cfg(feature = "plugin-template-facts")]
pub mod plugin_template;
