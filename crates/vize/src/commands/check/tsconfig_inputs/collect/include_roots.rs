use std::path::{Path, PathBuf};

use vize_l0::FxHashSet;

use super::{
    FileCollectionOptions, GlobSpec, InputSelection, SERIAL_WALK_DIRECTORY_BUDGET,
    linked_directories, normalize_input_path, should_skip_generated_for_root, walk,
};

pub(in crate::commands::check::tsconfig_inputs) struct IncludeRootScan {
    pub(crate) files: Vec<PathBuf>,
    pub(crate) noted: bool,
    pub(crate) linked_roots: Vec<PathBuf>,
    pub(crate) used_linked_walk: bool,
}

/// Walk the project root and every include root outside it.
/// `normalized_project_root` is spelled by `normalize_input_path`.
pub(in crate::commands::check::tsconfig_inputs) fn collect_supported_files_for_include_roots(
    normalized_project_root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
) -> IncludeRootScan {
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

    let any = options.selection == InputSelection::Any;
    let options = if any && roots.len() > 1 {
        FileCollectionOptions {
            selection: InputSelection::All,
            ..options
        }
    } else {
        options
    };
    let mut files = Vec::new();
    let mut seen_files = FxHashSet::default();
    let mut noted = false;
    let mut linked_roots = Vec::new();
    let mut saw_linked_walk = false;
    let mut detected_links = Vec::with_capacity(roots.len());
    for root in &roots {
        let (walked, passed_input, covered_hidden_roots) = walk(
            root,
            includes,
            excludes,
            options,
            SERIAL_WALK_DIRECTORY_BUDGET,
        );
        if covered_hidden_roots {
            linked_roots.push(root.clone());
        }
        detected_links.push(covered_hidden_roots);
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
    if saw_linked_walk && roots.len() > 1 && options.selection != InputSelection::Any {
        // Rerun only the already approved roots in linked mode. The first
        // spelling claims each directory, even if no file in it was selected.
        files.clear();
        noted = false;
        let mut claims = FxHashSet::default();
        let mut replay: Vec<_> = roots.into_iter().zip(detected_links).collect();
        // The primary project keeps its precedence. Among additional roots,
        // parents must claim directories before their overlapping descendants.
        if let Some((_, additional_roots)) = replay.split_first_mut() {
            additional_roots.sort_unstable_by(|(left, _), (right, _)| left.cmp(right));
        }
        linked_roots.clear();
        for (root, follow_directory_links) in replay {
            // A linked parent has already applied the matcher even where
            // it selected nothing. Do not reopen a redundant descendant.
            // Explicit generated roots retain their own walk policy.
            if linked_roots.iter().any(|parent| {
                root.starts_with(parent)
                    && should_skip_generated_for_root(parent)
                        == should_skip_generated_for_root(&root)
            }) {
                continue;
            }
            if follow_directory_links {
                linked_roots.push(root.clone());
            }
            let (walked, passed_input) = linked_directories::walk_with_claims(
                &root,
                &root,
                includes,
                excludes,
                options,
                &mut claims,
                follow_directory_links,
            );
            files.extend(walked);
            noted |= passed_input;
        }
    }
    files.sort();
    if any {
        files.truncate(1);
    }
    IncludeRootScan {
        files,
        noted,
        linked_roots,
        used_linked_walk: saw_linked_walk,
    }
}

pub(in crate::commands::check::tsconfig_inputs) fn directory_entry_identity(
    path: &Path,
) -> PathBuf {
    path.parent()
        .zip(path.file_name())
        .and_then(|(parent, name)| {
            parent.canonicalize().ok().map(|directory| {
                vize_l0::path::normalize_windows_verbatim_path(directory).join(name)
            })
        })
        .unwrap_or_else(|| path.to_path_buf())
}
