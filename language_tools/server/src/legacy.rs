//! Legacy Vue (v0.10 / v0.11 / v1 / v2) editor / LSP surface.
//!
//! This module is the consolidation point for pre-Vue-3 ("legacy") editor
//! features (hover, completion, definitions, diagnostics) in `vize_language_server`. It
//! is gated behind the `legacy` cargo feature (which also turns on
//! `vize_typechecker/legacy`) and is **not** compiled into the default Vue 3 (`vize`)
//! binary: legacy support is strictly opt-in.
//!
//! The version model is shared from [`vize_typechecker::legacy`] (re-exported from
//! [`vize_parser::legacy`]) so the parser, type checker, and editor layers all
//! agree on which legacy line is in play, and dialects are resolved once per
//! document into a [`LegacyDialectCapabilities`] set rather than re-matched in
//! hot paths.

pub use vize_typechecker::legacy::{
    DirectiveArgStyle, LegacyDialectCapabilities, LegacyVueVersion,
};
