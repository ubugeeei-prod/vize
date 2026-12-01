//! Shared TypeScript project-reference ownership.
//!
//! Editor project selection and CLI program partitioning must use the same
//! effective `files` / `include` / `exclude` interpretation. Keeping that
//! authority here also lets the editor use a referenced config's inherited
//! compiler options without teaching either consumer its own tsconfig dialect.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rayon::prelude::*;
use vize_carton::FxHashMap;

pub(super) mod graph;
mod ownership;
mod snapshot;
mod spec;

pub use ownership::{TsconfigOwnershipCache, TsconfigOwnershipOptions, TsconfigSourceKind};
pub use snapshot::TsconfigOwnershipSnapshot;
pub use vize_l0::typescript_ownership::{TsconfigWildcard, TsconfigWildcardUsage};

use super::super::tsconfig_paths::{
    normalize_path_lexically, parse_jsonc_value, resolve_extended_tsconfig_path,
};

/// The transitive project configs referenced by `tsconfig_path`, in stable
/// declaration order. The solution shell itself is omitted.
pub(in super::super) fn referenced_project_configs(tsconfig_path: &Path) -> Vec<PathBuf> {
    let mut cache = TsconfigOwnershipCache::default();
    cache
        .project_paths(tsconfig_path)
        .into_iter()
        .skip(1)
        .collect()
}

pub(in super::super) fn referenced_project_configs_with_inputs(
    tsconfig_path: &Path,
    inputs: Option<&super::compiler_inputs::CompilerInputs>,
) -> Vec<PathBuf> {
    graph::collect_project_paths_with_inputs(tsconfig_path, inputs)
        .into_iter()
        .skip(1)
        .collect()
}

/// Authored sources under `project_root` that this tsconfig's `files` /
/// `include` accepts. The walk skips `node_modules`, VCS, build output, and
/// dot directories. TypeScript's `**` does not descend into hidden
/// directories, and a gitignore-aware walk would drop included sources the
/// diagnostic pass still has to see.
pub(in super::super) fn included_sources(
    tsconfig_path: &Path,
    project_root: &Path,
    walks: Option<&IncludedSourceWalks>,
) -> Vec<PathBuf> {
    let Some(spec) = spec::SpecCache::default().load(tsconfig_path) else {
        return Vec::new();
    };
    let case_sensitive = !cfg!(windows);
    let candidates = walks.map_or_else(
        || Arc::new(walk_source_candidates(project_root)),
        |walks| walks.candidates(project_root),
    );
    let mut found = candidates
        .par_iter()
        .filter(|(normalized, kind)| spec.includes_normalized(normalized, case_sensitive, *kind))
        .map(|(normalized, _)| normalized.clone())
        .collect::<Vec<_>>();
    found.sort();
    found.dedup();
    found
}

/// Source candidates of one walk: canonical path and source kind.
type SourceCandidates = Vec<(PathBuf, TsconfigSourceKind)>;

/// The walks [`included_sources`] made, by project root. Programs of one
/// check share a root and only differ in the `include` they match, so one
/// handle per run walks and canonicalizes each root once.
#[derive(Clone, Default)]
pub struct IncludedSourceWalks {
    walks: Arc<Mutex<FxHashMap<PathBuf, Arc<SourceCandidates>>>>,
}

impl IncludedSourceWalks {
    fn candidates(&self, project_root: &Path) -> Arc<SourceCandidates> {
        let mut walks = self
            .walks
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        walks
            .entry(project_root.to_path_buf())
            .or_insert_with(|| Arc::new(walk_source_candidates(project_root)))
            .clone()
    }
}

fn walk_source_candidates(project_root: &Path) -> SourceCandidates {
    let mut candidates = Vec::new();
    for entry in walkdir::WalkDir::new(project_root)
        .into_iter()
        .filter_entry(|entry| {
            if entry.depth() == 0 {
                return true;
            }
            let name = entry.file_name().to_string_lossy();
            name != "node_modules" && name != ".git" && name != "target" && !name.starts_with('.')
        })
    {
        let Ok(entry) = entry else {
            continue;
        };
        let path = entry.path();
        // The walk already knows the file type; only symlinks need a stat.
        let linked = entry.path_is_symlink();
        let is_file = if linked {
            path.is_file()
        } else {
            entry.file_type().is_file()
        };
        if !is_file {
            continue;
        }
        // Generated `.d.ts` keeps its authored path. Mirroring it loads the
        // module twice.
        if crate::batch::declaration_path::is_declaration_file(path) {
            continue;
        }
        let Some(kind) = included_source_kind(path) else {
            continue;
        };
        candidates.push((path.to_path_buf(), kind, linked));
    }
    // Canonicalizing dominates, and a `realpath` costs one lookup per path
    // component. A file that is not itself a link resolves to its resolved
    // directory plus the name the walk read, so each directory resolves once.
    let mut directories: Vec<&Path> = candidates
        .iter()
        .filter(|(_, _, linked)| !linked)
        .filter_map(|(path, _, _)| path.parent())
        .collect();
    directories.sort_unstable();
    directories.dedup();
    let resolved: FxHashMap<&Path, PathBuf> = directories
        .into_par_iter()
        .map(|directory| (directory, graph::normalize_path(directory)))
        .collect();
    candidates
        .par_iter()
        .map(|(path, kind, linked)| {
            let normalized = match (linked, path.parent(), path.file_name()) {
                (false, Some(parent), Some(name)) => resolved
                    .get(parent)
                    .map_or_else(|| graph::normalize_path(path), |dir| dir.join(name)),
                _ => graph::normalize_path(path),
            };
            (normalized, *kind)
        })
        .collect()
}

fn included_source_kind(path: &Path) -> Option<TsconfigSourceKind> {
    match path.extension().and_then(|extension| extension.to_str()) {
        Some("js" | "jsx" | "mjs" | "cjs") => Some(TsconfigSourceKind::JavaScript),
        Some("vue" | "ts" | "tsx" | "mts" | "cts") => Some(TsconfigSourceKind::Typed),
        _ => None,
    }
}

/// Select the unique effective project that owns an authored source. Missing
/// or ambiguous ownership fails closed to the solution shell.
pub(in super::super) fn effective_config_for_source(
    tsconfig_path: &Path,
    source_path: &Path,
) -> PathBuf {
    TsconfigOwnershipCache::default().effective_config_for_source(
        tsconfig_path,
        source_path,
        TsconfigSourceKind::Typed,
    )
}

#[cfg(test)]
mod snapshot_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod wildcard_tests;
