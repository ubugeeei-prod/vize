//! Filesystem walking and hidden-root expansion.

use std::path::{Path, PathBuf};

use ignore::WalkBuilder;
use vize_l0::FxHashSet;

use super::glob::{normalize_input_path, normalize_walked_path};
use super::implicit_exclude::is_package_folder;
use super::matching::{
    SupportedFileOptions, is_declaration_name, is_generated_codegen_declaration_path,
    is_generated_path, is_hidden_path_segment, is_nuxt_import_manifest_path,
    is_supported_check_file_with_options, matches_tsconfig_patterns,
    should_skip_generated_for_root,
};
use super::spec::{FileCollectionOptions, GlobSpec, InputSelection};

mod linked_directories;

pub(super) fn collect_supported_files_with_options(
    root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
) -> Vec<PathBuf> {
    collect_with_serial_budget(
        root,
        includes,
        excludes,
        options,
        SERIAL_WALK_DIRECTORY_BUDGET,
    )
}

/// [`collect_supported_files_with_options`], and whether the walk passed an
/// input an [`InputSelection::Any`] walk of the same tree would return.
pub(super) fn collect_noting_any_input(
    root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
) -> (Vec<PathBuf>, bool) {
    let (files, noted, _) = walk(
        root,
        includes,
        excludes,
        options,
        SERIAL_WALK_DIRECTORY_BUDGET,
    );
    (files, noted)
}

fn collect_with_serial_budget(
    root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
    serial_budget: usize,
) -> Vec<PathBuf> {
    walk(root, includes, excludes, options, serial_budget).0
}

/// Selected files, whether any input passed, and whether the linked traversal
/// also covered the explicitly selected hidden directories below this root.
fn walk(
    root: &Path,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
    options: FileCollectionOptions,
    serial_budget: usize,
) -> (Vec<PathBuf>, bool, bool) {
    // Canonicalize only the root. The matched files are sorted after collection,
    // so the parallel walk can avoid
    // expensive per-entry canonicalization without making CLI output unstable.
    let skip_generated = should_skip_generated_for_root(root);
    let normalized_root = normalize_input_path(root);
    if vize_carton::path::is_git_metadata_path(&normalized_root) {
        return (Vec::new(), false, false);
    }
    let directory_includes = includes.to_vec();
    let noted = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let noting = (options.selection == InputSelection::DeclarationsNotingAny).then(|| {
        (
            includes.to_vec(),
            excludes.to_vec(),
            std::sync::Arc::clone(&noted),
        )
    });
    let found_link = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let keep_entry = {
        let found_link = std::sync::Arc::clone(&found_link);
        move |entry: &ignore::DirEntry| {
            let directory = entry.file_type().is_some_and(|kind| kind.is_dir());
            let path = entry.path();
            let in_git_metadata = || vize_carton::path::is_git_metadata_path(path);
            if !options.respect_ignore_files
                && entry.path_is_symlink()
                && !in_git_metadata()
                && (!skip_generated || !is_generated_path(path))
                && !skip_implicit_package_directory(path, &directory_includes)
                && (directory_includes.is_empty()
                    || directory_includes
                        .iter()
                        .any(|include| include.may_include_directory(path)))
                && path.is_dir()
            {
                found_link.store(true, std::sync::atomic::Ordering::Relaxed);
            }
            if !options.respect_ignore_files
                && !options.include_hidden
                && entry.depth() != 0
                && entry.file_name().to_string_lossy().starts_with('.')
            {
                return false;
            }
            // A declaration-only walk decides by the entry's name, so an
            // ordinary input costs its directory entry and nothing more. Noting
            // whether any input exists looks at ordinary entries only until the
            // first one is found.
            if options.selection.declarations_only()
                && !directory
                && !is_declaration_name(entry.file_name())
            {
                if let Some((includes, excludes, noted)) = &noting
                    && !noted.load(std::sync::atomic::Ordering::Relaxed)
                    && !in_git_metadata()
                {
                    #[cfg(test)]
                    walk_probe::record(path);
                    if selects_input(entry, options, skip_generated, includes, excludes) {
                        noted.store(true, std::sync::atomic::Ordering::Relaxed);
                    }
                }
                return false;
            }
            !in_git_metadata()
                && (!directory
                    || ((!skip_generated || !is_generated_path(path))
                        && (options.respect_ignore_files
                            || !skip_implicit_package_directory(path, &directory_includes))))
        }
    };
    let walker_for = |first: &Path| {
        let mut builder = WalkBuilder::new(first);
        builder
            .standard_filters(options.respect_ignore_files)
            .hidden(options.respect_ignore_files && !options.include_hidden);
        // The working directory only anchors global gitignores. Without
        // ignore files nothing reads it, so skip the getcwd every build does.
        if !options.respect_ignore_files {
            builder.current_dir(first);
        }
        builder
    };

    let collected = std::sync::Mutex::new(Vec::<PathBuf>::new());
    // Returns whether the walk should stop: an `Any` selection found an input.
    let visit = |entry: &ignore::DirEntry| -> bool {
        let path = entry.path();
        #[cfg(test)]
        if !entry.file_type().is_some_and(|kind| kind.is_dir()) {
            walk_probe::record(path);
        }
        if selects_input(entry, options, skip_generated, includes, excludes)
            && let Ok(mut collected) = collected.lock()
        {
            collected.push(normalize_walked_path(root, &normalized_root, path));
            noted.store(true, std::sync::atomic::Ordering::Relaxed);
            return options.selection == InputSelection::Any;
        }
        false
    };

    // Most program roots are small trees, where spawning and joining the
    // parallel walker's threads costs more than reading the directories. Walk
    // serially until a directory budget is spent; directories admitted after
    // that are deferred, unentered, to one parallel walk. The parallel walk
    // reads the same ignore files for them (their ancestors' and their own)
    // and applies the same entry filter below them, so the visited set is the
    // one a single walk from `root` visits.
    let deferral = std::sync::Arc::new(std::sync::Mutex::new(Deferral::default()));
    let serial = {
        let deferral = std::sync::Arc::clone(&deferral);
        let keep_entry = keep_entry.clone();
        walker_for(root)
            .filter_entry(move |entry| {
                if !keep_entry(entry) {
                    return false;
                }
                if !entry.file_type().is_some_and(|kind| kind.is_dir()) {
                    return true;
                }
                let mut deferral = deferral
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner);
                if deferral.entered < serial_budget {
                    deferral.entered += 1;
                    true
                } else {
                    deferral.deferred.push(entry.path().to_path_buf());
                    false
                }
            })
            .build()
    };
    for entry in serial.flatten() {
        if visit(&entry) {
            return (finish_collected(collected), true, false);
        }
    }
    let deferred = std::mem::take(
        &mut deferral
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .deferred,
    );
    if let Some((first, rest)) = deferred.split_first() {
        let mut builder = walker_for(first);
        for directory in rest {
            builder.add(directory);
        }
        let walker = builder.filter_entry(keep_entry).build_parallel();
        walker.run(|| {
            let visit = &visit;
            Box::new(move |entry| match entry {
                Ok(entry) if visit(&entry) => ignore::WalkState::Quit,
                _ => ignore::WalkState::Continue,
            })
        });
    }
    if found_link.load(std::sync::atomic::Ordering::Relaxed) {
        let (files, noted) =
            linked_directories::walk(root, &normalized_root, includes, excludes, options);
        return (files, noted, true);
    }
    let noted = noted.load(std::sync::atomic::Ordering::Relaxed);
    (finish_collected(collected), noted, false)
}

/// Whether a walked entry is an input of the walked program.
fn selects_input(
    entry: &ignore::DirEntry,
    options: FileCollectionOptions,
    skip_generated: bool,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
) -> bool {
    let path = entry.path();
    selects_input_path(path, options, skip_generated, includes, excludes) && is_walked_file(entry)
}

fn selects_input_path(
    path: &Path,
    options: FileCollectionOptions,
    skip_generated: bool,
    includes: &[GlobSpec],
    excludes: &[GlobSpec],
) -> bool {
    is_supported_check_file_with_options(
        path,
        SupportedFileOptions {
            include_js: options.include_js,
            include_jsx: options.include_jsx,
        },
    ) && (!skip_generated || !is_generated_path(path))
        && !is_nuxt_import_manifest_path(path)
        && !is_generated_codegen_declaration_path(path)
        && matches_tsconfig_patterns(path, includes, excludes)
}

/// Directories a program walk enters serially before it hands the rest of the
/// tree to the parallel walker.
const SERIAL_WALK_DIRECTORY_BUDGET: usize = 64;

#[derive(Default)]
struct Deferral {
    entered: usize,
    deferred: Vec<PathBuf>,
}

fn finish_collected(collected: std::sync::Mutex<Vec<PathBuf>>) -> Vec<PathBuf> {
    let Ok(mut collected) = collected.into_inner() else {
        return Vec::new();
    };
    collected.sort();
    collected.dedup();
    collected
}

/// Readdir already typed every entry; only a symlink needs a stat.
fn is_walked_file(entry: &ignore::DirEntry) -> bool {
    match entry.file_type() {
        Some(kind) if !kind.is_symlink() => kind.is_file(),
        _ => entry.path().is_file(),
    }
}

/// Avoid walking installed dependencies once filesystem ignore rules no longer
/// decide a configured program's roots. Wildcards cannot select a package-folder
/// segment. A literal package segment can, so retain that include's traversal
/// conservatively and let its complete matcher select the final files.
pub(super) fn skip_implicit_package_directory(path: &Path, includes: &[GlobSpec]) -> bool {
    let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    is_package_folder(name)
        && !includes.iter().any(|include| {
            include.base_dir().starts_with(path)
                || (path.starts_with(include.base_dir()) && include.names_literal_segment(name))
        })
}

/// Walk the project root and every include root outside it.
/// `normalized_project_root` is spelled by `normalize_input_path`.
pub(super) fn collect_supported_files_for_include_roots(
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
    files.sort();
    (files, noted, covered_project_hidden_roots)
}

pub(super) fn explicit_hidden_include_roots(
    project_root: &Path,
    includes: &[GlobSpec],
) -> Vec<PathBuf> {
    let normalized_project_root = normalize_input_path(project_root);
    let mut roots = Vec::new();
    let mut seen = FxHashSet::default();

    for include in includes {
        if path_has_hidden_component_under_root(include.base_dir(), &normalized_project_root) {
            push_hidden_include_root(&mut roots, &mut seen, include.base_dir());
        }
        if let Some(root) = hidden_pattern_root(include) {
            push_hidden_include_root(&mut roots, &mut seen, root);
        }
        push_wildcard_hidden_roots(&mut roots, &mut seen, include);
    }

    roots
}

/// Include roots whose hidden directory is spelled out by the include pattern
/// itself, such as `packages/docs/.vitepress/theme/components`.
///
/// `tsc` drops dot-directories only while expanding wildcards; a literal path
/// segment is matched literally, so these files are part of the program and
/// must be checked. This is narrower than [`explicit_hidden_include_roots`],
/// which also treats a tsconfig that merely *lives* in a hidden directory
/// (`.nuxt/tsconfig.json`) as a hidden root — appropriate when collecting
/// ambient declarations, but not for deciding what to typecheck.
pub(super) fn explicit_hidden_pattern_roots(includes: &[GlobSpec]) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let mut seen = FxHashSet::default();

    for include in includes {
        if let Some(root) = hidden_pattern_root(include) {
            push_hidden_include_root(&mut roots, &mut seen, root);
        }
        push_wildcard_hidden_roots(&mut roots, &mut seen, include);
    }

    roots
}

/// Hidden directories an include reaches through a wildcard before its
/// literal dot-directory segment, such as `apps/site/.nuxt` for
/// `apps/*/.nuxt/**/*.d.ts`.
///
/// `tsc` expands the wildcard part itself, never entering a dot-directory or
/// a package folder there, and then matches the literal segment. Walk the
/// same directories and keep each hidden child the include names; the
/// include's own matcher still decides which files below it are selected.
fn push_wildcard_hidden_roots(
    roots: &mut Vec<PathBuf>,
    seen: &mut FxHashSet<PathBuf>,
    include: &GlobSpec,
) {
    if !include.names_hidden_segment_after_wildcard() {
        return;
    }
    let Some(base) = include.walk_base() else {
        return;
    };
    let mut pending = vec![base.to_path_buf()];
    while let Some(directory) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(&directory) else {
            continue;
        };
        for entry in entries.flatten() {
            if !entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                continue;
            }
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if is_hidden_path_segment(name) {
                if include.names_literal_segment(name) {
                    push_hidden_include_root(roots, seen, &path);
                }
            } else if !is_package_folder(name) {
                pending.push(path);
            }
        }
    }
}

fn push_hidden_include_root(roots: &mut Vec<PathBuf>, seen: &mut FxHashSet<PathBuf>, root: &Path) {
    let root = normalize_input_path(root);
    if root.is_dir() && seen.insert(root.clone()) {
        roots.push(root);
    }
}

fn path_has_hidden_component_under_root(path: &Path, root: &Path) -> bool {
    let relative = path.strip_prefix(root).unwrap_or(path);
    relative.components().any(|component| {
        component
            .as_os_str()
            .to_str()
            .is_some_and(is_hidden_path_segment)
    })
}

/// The literal directory prefix of an include that spells out a hidden
/// segment, i.e. `tsc`'s include base path. Stopping at the hidden segment
/// instead walked a whole `node_modules/.pnpm` store for one Nuxt module path.
fn hidden_pattern_root(include: &GlobSpec) -> Option<&Path> {
    include
        .literal_directories()
        .components()
        .any(|segment| {
            segment
                .as_os_str()
                .to_str()
                .is_some_and(is_hidden_path_segment)
        })
        .then(|| include.base_dir())
}

/// Test-only record of the files a walk examined past their directory entry.
#[cfg(test)]
pub(crate) mod walk_probe;

#[cfg(test)]
mod serial_budget_tests;

#[cfg(test)]
mod noting_tests;
