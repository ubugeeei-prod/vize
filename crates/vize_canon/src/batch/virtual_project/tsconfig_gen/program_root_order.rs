//! Explicit `files` precede wildcard inputs in the order the configuration names them.

use std::path::PathBuf;
use vize_carton::{FxHashMap, FxHashSet, String};

use super::VirtualProject;

#[derive(Default)]
pub(in crate::batch::virtual_project) struct AmbientOrder {
    pub(in crate::batch::virtual_project) global_augmentation_names: FxHashSet<String>,
    pub(in crate::batch::virtual_project) explicit_file_order: Vec<PathBuf>,
}

impl VirtualProject {
    /// Keep the first spelling of each configured root; absent roots never replace members.
    pub fn set_program_root_order(&mut self, paths: impl IntoIterator<Item = PathBuf>) {
        self.ambient_order.explicit_file_order = paths.into_iter().collect();
    }

    pub(super) fn order_program_root_includes(&self, includes: &mut [String]) {
        if self.ambient_order.explicit_file_order.is_empty() {
            return;
        }
        let mut positions = FxHashMap::default();
        for path in &self.ambient_order.explicit_file_order {
            // Registration keeps the supplied spelling, so try it before the canonical path.
            let Some(virtual_path) = self.original_index.get(path).or_else(|| {
                self.original_index
                    .get(&vize_carton::path::canonicalize_non_verbatim(path))
            }) else {
                continue;
            };
            let Some(file) = self.virtual_files.get(virtual_path) else {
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

#[cfg(test)]
mod tests;
