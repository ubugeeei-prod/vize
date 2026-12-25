//! # vize_cli_shared
//!
//! What more than one `vize` command needs and no single area owns: the config
//! they load, how they print diagnostics and profiles, and how they start their
//! workers. A command itself lives with the area it serves.

extern crate alloc;

pub mod atomic_write;
pub mod config;
pub mod config_stdin;
pub mod davinci_ice;
/// Ordered lint-plan resolution and provenance for inspector consumers.
pub mod lint_plan;
pub mod locale_catalog;
pub mod node_module;
pub mod profile_export;
pub mod profile_support;
pub mod project_nuxt;
pub mod project_ssr;
pub mod render;

/// Stack reserved for each parallel worker. A worker parses and walks one
/// authored file whose nesting the author does not bound; the reservation is
/// address space, and only the pages a file needs are committed.
pub const WORKER_STACK_BYTES: usize = 64 * 1024 * 1024;

/// Give the global worker pool [`WORKER_STACK_BYTES`] stacks unless a command
/// has already sized it.
pub fn start_worker_pool() {
    let _ = rayon::ThreadPoolBuilder::new()
        .stack_size(WORKER_STACK_BYTES)
        .build_global();
}
