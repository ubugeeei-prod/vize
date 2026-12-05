//! Function mode script compilation.
//!
//! This module handles compilation of script setup in function mode,
//! where the setup function returns bindings for use by a separate render function.
//! The compilation is split into:
//! - `compiler`: the main `compile_script_setup` entry point
//! - `helpers`: utility functions (backtick counting, TS detection, reserved words, top-level await)
//! - `imports`: import deduplication logic

mod compiler;
mod expose;
pub(crate) mod helpers;
pub(crate) mod imports;
mod model;
mod module_scope;
mod options;
mod prop_types;
mod returned;
mod runtime_props;

#[cfg(test)]
mod tests;

pub(crate) use compiler::compile_script_setup_with_props_destructure;
pub use helpers::contains_top_level_await;
pub use imports::dedupe_imports;
pub use options::compile_script_setup;
