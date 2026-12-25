//! Generated-output discovery boundaries.

use super::{TARGET_DIR, TURBO_STATE_DIR, VIZE_CACHE_DIR};
use std::path::Path;

pub(super) fn is_generated_path(path: &Path) -> bool {
    path.components().any(|component| {
        component
            .as_os_str()
            .to_str()
            .is_some_and(is_generated_component)
    })
}

/// Build output and tool state: `target/`, Turborepo's `.turbo/` logs, and the
/// `.vize/` trees Vize writes inside a package or under `node_modules`.
fn is_generated_component(name: &str) -> bool {
    name == TARGET_DIR || name == TURBO_STATE_DIR || name == VIZE_CACHE_DIR
}
