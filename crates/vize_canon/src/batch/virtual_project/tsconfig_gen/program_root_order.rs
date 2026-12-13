//! Explicit `files` precede wildcard inputs in the order the configuration names them.

use std::path::PathBuf;
use vize_carton::{FxHashMap, String};

use super::VirtualProject;

impl VirtualProject {
    /// Keep the first spelling of each configured root; absent roots never replace members.
    pub fn set_program_root_order(&mut self, paths: impl IntoIterator<Item = PathBuf>) {
        self.program_root_order = paths
            .into_iter()
            .map(|path| vize_carton::path::canonicalize_non_verbatim(&path))
            .collect();
    }

    pub(super) fn order_program_root_includes(&self, includes: &mut [String]) {
        if self.program_root_order.is_empty() {
            return;
        }
        let mut positions = FxHashMap::default();
        for path in &self.program_root_order {
            let Some(file) = self.virtual_files.get(path) else {
                continue;
            };
            let Ok(relative) = file.virtual_path.strip_prefix(&self.virtual_root) else {
                continue;
            };
            let next = positions.len();
            positions
                .entry(String::from(relative.to_string_lossy().as_ref()))
                .or_insert(next);
        }
        // Stable sorting preserves the existing deterministic order of all other roots.
        includes.sort_by_key(|path| positions.get(path).copied().unwrap_or(usize::MAX));
    }
}
