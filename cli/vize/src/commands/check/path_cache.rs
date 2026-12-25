//! Run-scoped memoization of `Path::canonicalize` results.

use std::path::{Path, PathBuf};

use vize_shared_lib::{FxHashMap, typescript_ownership::LinkedSources};

/// Run-scoped cache of `Path::canonicalize` results.
///
/// Canonicalization hits the filesystem on every call, and the explicit-subset
/// check path canonicalizes the same paths repeatedly: once to build the
/// reported-file set, once per diagnostic when filtering, and once per
/// resolution while walking transitive relative imports. Sharing one per-run
/// cache across those sites keeps each unique path at a single syscall.
///
/// Paths that fail to canonicalize (e.g. not on disk) memoize their original
/// spelling, matching the previous per-call `unwrap_or` fallback.
#[derive(Default)]
pub(super) struct CanonicalPathCache {
    cache: FxHashMap<PathBuf, PathBuf>,
    linked: LinkedSources,
}

impl CanonicalPathCache {
    /// Canonicalize `path`, falling back to the original spelling when the
    /// path cannot be resolved on disk. A source selected through a link keeps
    /// its authored path, which is its identity in the TypeScript program.
    pub(super) fn canonicalize(&mut self, path: &Path) -> PathBuf {
        if !self.linked.is_empty() {
            return self.linked.identity(path);
        }
        if let Some(cached) = self.cache.get(path) {
            return cached.clone();
        }
        let canonical = vize_carton::path::canonicalize_non_verbatim(path);
        self.cache.insert(path.to_path_buf(), canonical.clone());
        canonical
    }

    /// Record the links that `files`, selected by the program at
    /// `project_root`, cross. Only a file with another physical path costs
    /// more than the lookup every selected file takes anyway.
    pub(super) fn record_linked_sources(&mut self, project_root: &Path, files: &[PathBuf]) {
        let mut linked = std::mem::take(&mut self.linked);
        for file in files {
            if self.canonicalize(file) != *file {
                linked.record(project_root, file);
            }
        }
        self.linked = linked;
    }

    pub(super) fn linked_sources(&self) -> &LinkedSources {
        &self.linked
    }
}

#[cfg(test)]
mod tests {
    use super::CanonicalPathCache;

    #[test]
    fn canonicalizes_existing_paths_and_memoizes_missing_ones() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("a.ts");
        std::fs::write(&file, "export const a = 1;\n").unwrap();

        let mut cache = CanonicalPathCache::default();
        let canonical = cache.canonicalize(&file);
        assert_eq!(
            canonical,
            vize_carton::path::canonicalize_non_verbatim(&file)
        );
        // Cached lookups return the same result.
        assert_eq!(cache.canonicalize(&file), canonical);

        let missing = temp.path().join("missing.ts");
        assert_eq!(cache.canonicalize(&missing), missing);
        assert_eq!(cache.canonicalize(&missing), missing);
    }
}
