//! Deterministic configured traversal when an input tree contains links.
//!
//! Keep matching and reporting authored paths, but enter each physical
//! directory only once, in sorted traversal order. The regular parallel walk
//! remains the fast path for trees without symlinked directories.

use std::path::{Path, PathBuf};

use vize_l0::FxHashSet;
use vize_l0::path::{is_git_metadata_path, normalize_windows_verbatim_path};

use super::{
    FileCollectionOptions, GlobSpec, InputSelection, is_declaration_name,
    is_generated_codegen_declaration_path, is_generated_path, is_nuxt_import_manifest_path,
    selects_input_path, should_skip_generated_for_root, skip_implicit_package_directory,
};

pub(super) fn walk(
    root: &Path,
    physical_root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
) -> (Vec<PathBuf>, bool) {
    walk_with_claims(
        root,
        physical_root,
        includes,
        excludes,
        options,
        &mut FxHashSet::default(),
        true,
    )
}

pub(super) fn walk_with_claims(
    root: &Path,
    physical_root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
    visited: &mut FxHashSet<PathBuf>,
    follow_directory_links: bool,
) -> (Vec<PathBuf>, bool) {
    if is_git_metadata_path(physical_root) {
        return (Vec::new(), false);
    }
    let mut pending = vec![(root.to_path_buf(), physical_root.to_path_buf())];
    let mut files = Vec::new();
    let mut noted = false;
    let skip_generated = should_skip_generated_for_root(root);
    while let Some((logical, physical)) = pending.pop() {
        // Validate both spellings before claiming the approved target.
        if canonical(&physical).as_ref() != Some(&physical)
            || (logical != physical && canonical(&logical).as_ref() != Some(&physical))
        {
            continue;
        }
        // An excluded base still owns its directory identity across roots,
        // but excluded child spellings must not claim their target.
        if excludes.iter().any(|exclude| exclude.matches(&logical)) {
            if logical == root {
                visited.insert(physical);
            }
            continue;
        }
        if visited.contains(&physical) {
            continue;
        }
        let entries = match std::fs::read_dir(&physical) {
            Ok(entries) => entries,
            Err(error) => {
                eprintln!(
                    "warning: cannot read configured input directory {}: {error}",
                    logical.display()
                );
                continue;
            }
        };
        // An unsuccessful read must not reserve a directory for the rest of
        // the walk; another eligible spelling can still be tried.
        visited.insert(physical.clone());
        let mut entries: Vec<_> = entries
            .filter_map(|entry| match entry {
                Ok(entry) => Some(entry),
                Err(error) => {
                    eprintln!(
                        "warning: cannot read configured input entry in {}: {error}",
                        logical.display()
                    );
                    None
                }
            })
            .collect();
        // Reverse insertion of child directories produces a sorted DFS.
        entries.sort_unstable_by_key(|entry| std::cmp::Reverse(entry.file_name()));
        for entry in entries {
            let name = entry.file_name();
            let path = logical.join(&name);
            let entry_path = physical.join(&name);
            let kind = match entry.file_type() {
                Ok(kind) => kind,
                Err(error) => {
                    eprintln!(
                        "warning: cannot inspect configured input {}: {error}",
                        path.display()
                    );
                    continue;
                }
            };
            if is_git_metadata_path(&path) || (skip_generated && is_generated_path(&path)) {
                continue;
            }
            // Keep linked traversal within the roots that this walk already
            // reads. A separate explicit include may add an external root.
            let linked_directory = kind.is_symlink() && entry_path.is_dir();
            let target = if linked_directory {
                if !follow_directory_links {
                    continue;
                }
                let Some(real) = canonical(&entry_path) else {
                    continue;
                };
                if !real.starts_with(physical_root)
                    || is_git_metadata_path(&real)
                    || (skip_generated && is_generated_path(&real))
                {
                    continue;
                }
                real
            } else {
                entry_path.clone()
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
            if declaration
                && !options.include_hidden_declarations
                && !options.include_hidden
                && super::path_has_hidden_component_under_root(&path, root)
            {
                continue;
            }
            if options.selection == InputSelection::Declarations && !declaration {
                continue;
            }
            if selects_input_path(&path, options, skip_generated, includes, excludes)
                && !is_generated_codegen_declaration_path(&entry_path)
                && !is_nuxt_import_manifest_path(&entry_path)
                && (kind.is_file() || (kind.is_symlink() && entry_path.is_file()))
                && (logical == physical || matches_approved_file(&path, &entry_path, physical_root))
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

fn canonical(path: &Path) -> Option<PathBuf> {
    path.canonicalize()
        .ok()
        .map(normalize_windows_verbatim_path)
}

fn matches_approved_file(path: &Path, entry_path: &Path, physical_root: &Path) -> bool {
    canonical(entry_path).is_some_and(|target| {
        target.starts_with(physical_root)
            && !is_git_metadata_path(&target)
            && canonical(path).as_ref() == Some(&target)
    })
}
