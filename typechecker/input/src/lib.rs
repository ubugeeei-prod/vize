//! # vize_typechecker_input
//!
//! The files a `tsconfig` program reads: what `files`, `include` and references
//! select, and what the selected sources import from there. `vize check` and the
//! content mapper server start from the same answer; neither is known here.

pub mod imports;
pub mod imports_aliases;
pub mod imports_package_routes;
pub mod path_cache;
pub mod patterns;
pub mod read_scope;
pub mod tsconfig_inputs;
