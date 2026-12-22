use std::path::{Path, PathBuf};

use vize_l0::FxHashSet;

use super::{
    FileCollectionOptions, GlobSpec, InputSelection, SERIAL_WALK_DIRECTORY_BUDGET,
    normalize_input_path, walk,
};

/// Walk the project root and every include root outside it.
/// `normalized_project_root` is spelled by `normalize_input_path`.
pub(in crate::commands::check::tsconfig_inputs) fn collect_supported_files_for_include_roots(
    normalized_project_root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
) -> (Vec<PathBuf>, bool, bool) {
    let mut roots = vec![normalized_project_root.to_path_buf()];
    let mut seen_roots = FxHashSet::default();
    seen_roots.insert(normalized_project_root.to_path_buf());

    for include in includes {
        let Some(walk_base) = include.walk_base() else {
            continue;
        };
        let root = normalize_input_path(walk_base);
        if root.is_dir()
            && !root.starts_with(normalized_project_root)
            && seen_roots.insert(root.clone())
        {
            roots.push(root);
        }
    }

    let mut files = Vec::new();
    let mut seen_files = FxHashSet::default();
    let mut noted = false;
    let mut covered_project_hidden_roots = false;
    let mut saw_linked_walk = false;
    for root in roots {
        let (walked, passed_input, covered_hidden_roots) = walk(
            &root,
            includes,
            excludes,
            options,
            SERIAL_WALK_DIRECTORY_BUDGET,
        );
        if root == normalized_project_root {
            covered_project_hidden_roots = covered_hidden_roots;
        }
        saw_linked_walk |= covered_hidden_roots;
        noted |= passed_input;
        for path in walked {
            if seen_files.insert(path.clone()) {
                files.push(path);
            }
        }
        if options.selection == InputSelection::Any && !files.is_empty() {
            break;
        }
    }
    if saw_linked_walk {
        // These roots have already been selected and walked. Deduplicate their
        // overlapping results, keeping the main project spelling first.
        let mut physical_files = FxHashSet::default();
        files.retain(|path| {
            physical_files.insert(
                path.canonicalize()
                    .map(vize_l0::path::normalize_windows_verbatim_path)
                    .unwrap_or_else(|_| path.clone()),
            )
        });
    }
    files.sort();
    (files, noted, covered_project_hidden_roots)
}
