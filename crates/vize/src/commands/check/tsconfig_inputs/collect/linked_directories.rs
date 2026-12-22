//! Deterministic configured traversal when an input tree contains links.
//!
//! Keep matching and reporting authored paths, but enter each physical
//! directory only once, in sorted traversal order. The regular parallel walk
//! remains the fast path for trees without symlinked directories.

use std::path::{Path, PathBuf};

use vize_l0::FxHashSet;
use vize_l0::path::{is_git_metadata_path, normalize_windows_verbatim_path};

use super::{
    FileCollectionOptions, GlobSpec, InputSelection, is_declaration_name, is_generated_path,
    selects_input_path, should_skip_generated_for_root, skip_implicit_package_directory,
};

pub(super) fn walk(
    root: &Path,
    physical_root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
) -> (Vec<PathBuf>, bool) {
    let mut visited = FxHashSet::default();
    let mut pending = vec![(root.to_path_buf(), physical_root.to_path_buf())];
    let mut files = Vec::new();
    let mut noted = false;
    let skip_generated = should_skip_generated_for_root(root);
    while let Some((logical, physical)) = pending.pop() {
        // Keep duplicate targets tied to their first matching name, even
        // when that name is excluded by the config.
        if !visited.insert(physical.clone())
            || excludes.iter().any(|exclude| exclude.matches(&logical))
        {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&logical) else {
            continue;
        };
        let mut entries: Vec<_> = entries.flatten().collect();
        // Reverse insertion of child directories produces a sorted DFS.
        entries.sort_unstable_by_key(|entry| std::cmp::Reverse(entry.file_name()));
        for entry in entries {
            let path = entry.path();
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            let name = entry.file_name();
            if is_git_metadata_path(&path)
                || (!options.include_hidden && name.to_string_lossy().starts_with('.'))
                || (skip_generated && is_generated_path(&path))
            {
                continue;
            }
            // Keep linked traversal within the roots that this walk already
            // reads. A separate explicit include may add an external root.
            let linked_directory = kind.is_symlink() && path.is_dir();
            let target = if linked_directory {
                let Ok(real) = path.canonicalize() else {
                    continue;
                };
                let real = normalize_windows_verbatim_path(real);
                if !real.starts_with(physical_root)
                    || is_git_metadata_path(&real)
                    || (skip_generated && is_generated_path(&real))
                {
                    continue;
                }
                real
            } else {
                physical.join(&name)
            };
            if kind.is_dir() || linked_directory {
                if !skip_implicit_package_directory(&path, includes)
                    && (includes.is_empty()
                        || includes
                            .iter()
                            .any(|include| include.may_include_directory(&path)))
                {
                    pending.push((path, target));
                }
                continue;
            }
            let declaration = is_declaration_name(&name);
            if options.selection == InputSelection::Declarations && !declaration {
                continue;
            }
            if selects_input_path(&path, options, skip_generated, includes, excludes)
                && (kind.is_file() || (kind.is_symlink() && path.is_file()))
            {
                noted = true;
                if !options.selection.declarations_only() || declaration {
                    files.push(path);
                    if options.selection == InputSelection::Any {
                        return (files, true);
                    }
                }
            }
        }
    }
    files.sort_unstable();
    (files, noted)
}
