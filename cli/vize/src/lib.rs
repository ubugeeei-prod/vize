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

extern crate alloc;

/// Rendering shared by every command's human-readable output.
pub use vize_cli_shared::render;

/// Ordered lint-plan resolution and provenance for inspector consumers.
pub use vize_cli_shared::lint_plan;

/// Shared project-selection sessions for native and CLI SFC compilation.
#[doc(hidden)]
pub use vize_compiler_command::type_projects;

/// Original style requests evaluated by the project's own upstream preprocessor.
#[cfg(feature = "original-upstream-styles")]
pub mod upstream_style;

mod commands;

/// Shared native CLI entrypoint.
pub mod cli;

/// Format one source text with `vize fmt`'s configuration and file policies.
#[cfg(feature = "glyph")]
pub mod format_api {
    pub use vize_formatter_command::source_api::{FormatConfig, FormatSettings, format_source};
}

/// Failure-safe source replacement shared with the native bindings.
pub mod source_write {
    pub use vize_cli_shared::atomic_write::atomic_write;
}

/// Headless performance harness for the interactive Doctor workspace.
#[cfg(feature = "profiling")]
#[doc(hidden)]
pub use crate::commands::doctor::DoctorTuiBenchmark;

/// Shared allocator, string, hash, and utility types.
pub use vize_shared_lib as carton;

/// Vue template AST, errors, and compiler options.
pub use vize_ast as relief;

/// Vue template tokenizer and parser.
pub use vize_parser as armature;

/// Core template compiler infrastructure.
pub use vize_atelier_core as atelier_core;

/// DOM mode template compiler.
pub use vize_compiler_vdom as atelier_dom;

/// Vapor mode template compiler.
pub use vize_compiler_vapor as atelier_vapor;

/// Single File Component (SFC) parser and compiler.
pub use vize_compiler_sfc as atelier_sfc;

/// Vue SFC formatter.
#[cfg(feature = "glyph")]
pub use vize_formatter as glyph;

/// Vue SFC linter.
pub use vize_linter as patina;

/// Vue-aware type checking and virtual TS generation.
pub use vize_typechecker as canon;

/// Musea art parsing and documentation core.
pub use vize_gallery as musea;

/// Compose SDK record batches with the component facts used by Doctor.
#[cfg(feature = "plugin-template-facts")]
pub mod plugin_template;
