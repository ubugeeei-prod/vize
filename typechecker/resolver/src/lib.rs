//! # vize_typechecker_resolver
//!
//! Which file or package a module specifier of a project reaches: relative and
//! `paths` specifiers to first-party files, package imports to their routes, and
//! whether such a route leads to Vue. What the project then does with the file is
//! decided by its callers.

pub mod package_resolution;
pub mod reachability;
pub mod resolution;
