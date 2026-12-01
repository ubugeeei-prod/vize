//! Batch checker construction and explicit installed-source lifetime ownership.

use std::path::{Path, PathBuf};

use rayon::prelude::*;

mod persistent;
pub(super) use persistent::PersistentStorageOwner;

use super::{
    BatchTypeChecker, BatchTypeCheckerOptions, CorsaExecutor, CorsaResult, IncrementalPaths,
    VirtualProject,
};

impl BatchTypeChecker {
    /// Create a new batch type checker.
    pub fn new(project_root: &Path) -> CorsaResult<Self> {
        Self::with_options(project_root, BatchTypeCheckerOptions::default())
    }

    /// Create a new batch type checker with explicit options.
    pub fn with_options(
        project_root: &Path,
        options: BatchTypeCheckerOptions,
    ) -> CorsaResult<Self> {
        Self::with_options_and_corsa_path(project_root, options, None)
    }

    /// Create a new batch type checker with options and an optional Corsa path.
    pub fn with_options_and_corsa_path(
        project_root: &Path,
        options: BatchTypeCheckerOptions,
        corsa_path: Option<&Path>,
    ) -> CorsaResult<Self> {
        Self::with_runtime_root(project_root, None, options, corsa_path)
    }

    /// Create a batch type checker whose native runtime belongs to
    /// `runtime_root`, the directory that owns the program.
    ///
    /// The materialized project root also covers the program's sources outside
    /// that owner, such as a tsconfig `include` of `../shared`, so it can be an
    /// ancestor that installs no packages. Runtime discovery and a relative
    /// Corsa path start from the owner instead; its ancestor walk still reaches
    /// the project root. `None` uses the project root.
    pub fn with_runtime_root(
        project_root: &Path,
        runtime_root: Option<&Path>,
        options: BatchTypeCheckerOptions,
        corsa_path: Option<&Path>,
    ) -> CorsaResult<Self> {
        let project = VirtualProject::new(project_root)?;
        let mut project = project;
        project.set_tsconfig_path(options.tsconfig_path);
        project.set_virtual_ts_options(options.virtual_ts_options);
        if let Some(runtime_root) = runtime_root {
            project.set_runtime_root(runtime_root);
        }
        let runtime_root = runtime_root.unwrap_or_else(|| project.project_root());
        let executor = CorsaExecutor::with_corsa_path(runtime_root, corsa_path)?;

        Ok(Self {
            project,
            executor,
            scanned: false,
            server_count: None,
            incremental_paths: IncrementalPaths::new(),
            owned_storage: None,
            persistent_storage_owner: None,
            _persistent_storage_leases: None,
            foreign_declarations: Vec::new(),
        })
    }
}

impl BatchTypeChecker {
    pub(super) fn scope_initial_installed_sources<P>(
        &mut self,
        logical_paths: &[P],
        canonical_paths: &[PathBuf],
    ) -> CorsaResult<()>
    where
        P: AsRef<Path> + Sync,
    {
        if self.scanned || self.owned_storage.is_some() {
            return Ok(());
        }
        debug_assert_eq!(logical_paths.len(), canonical_paths.len());
        let project_root = self.project.project_root();
        let installed = logical_paths
            .par_iter()
            .zip(canonical_paths.par_iter())
            .any(|(logical, canonical)| {
                let logical = logical.as_ref();
                if logical.is_absolute() {
                    is_installed_source_pair(project_root, logical, canonical)
                } else {
                    is_installed_source_pair(project_root, &project_root.join(logical), canonical)
                }
            });
        if self.scope_persistent_initial_storage(installed)? || !installed {
            return Ok(());
        }
        // Scope before registration computes any virtual path. Package-route
        // bindings may already exist, but they have no materialized artifacts.
        if self.project.file_count() != 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                "Installed source roots require a fresh checker before registration",
            )
            .into());
        }
        let base = self
            .project
            .virtual_root()
            .parent()
            .ok_or_else(|| std::io::Error::other("Batch virtual root has no storage parent"))?;
        std::fs::create_dir_all(base)?;
        let key = self.project.installed_storage_key();
        let mut storage = super::installed_storage::InstalledStorage::claim(base, &key)?;
        storage.reset(&self.project.batch_build_info_dir(storage.path()))?;
        self.project.scope_batch_namespace(storage.path());
        self.owned_storage = Some(storage);
        Ok(())
    }
}

/// Whether `path` is an installed file of this project: a `node_modules`
/// segment lies below the project root in its logical spelling or in its
/// canonical one.
///
/// Private storage exists so an owned write below the virtual root's own
/// `node_modules/` cannot meet a package link that a previous command left in
/// the persistent namespace (#8274). A file outside the project root never
/// lands there: it mirrors into `__vize_external__`. A pnpm store file, or a
/// declaration that a shared tsconfig lists from a hoisted workspace root,
/// therefore keeps the persistent namespace, with its skipped rewrites and its
/// incremental build info.
#[cfg(test)]
fn is_installed_source(project_root: &Path, path: &Path) -> bool {
    let canonical = vize_carton::path::canonicalize_non_verbatim(path);
    is_installed_source_pair(project_root, path, &canonical)
}

fn is_installed_source_pair(project_root: &Path, logical: &Path, canonical: &Path) -> bool {
    installed_below_root(project_root, logical)
        || installed_canonical_below_root(project_root, canonical)
}

/// Every `node_modules` segment is tried, so a project that itself lives
/// below a `node_modules` directory still owns the files below its own one.
/// The directory before a segment exists in either spelling. Canonicalizing
/// only that much keeps a logical link root (`node_modules/selected` ->
/// elsewhere) below its project root.
fn installed_below_root(project_root: &Path, path: &Path) -> bool {
    path.components()
        .enumerate()
        .filter(|(_, part)| is_node_modules_component(part.as_os_str()))
        .any(|(installed_at, _)| {
            let prefix = path.components().take(installed_at).collect::<PathBuf>();
            vize_carton::path::canonicalize_non_verbatim(&prefix).starts_with(project_root)
        })
}

/// Canonical identities need no further realpath call. Their prefixes already
/// describe physical ownership, so a lexical containment check is sufficient.
fn installed_canonical_below_root(project_root: &Path, path: &Path) -> bool {
    path.components()
        .enumerate()
        .filter(|(_, part)| is_node_modules_component(part.as_os_str()))
        .any(|(installed_at, _)| {
            path.components()
                .take(installed_at)
                .collect::<PathBuf>()
                .starts_with(project_root)
        })
}

#[cfg(test)]
fn contains_node_modules(path: &Path) -> bool {
    path.components()
        .any(|part| is_node_modules_component(part.as_os_str()))
}

fn is_node_modules_component(part: &std::ffi::OsStr) -> bool {
    #[cfg(windows)]
    {
        part.to_str()
            .is_some_and(|value| value.eq_ignore_ascii_case("node_modules"))
    }
    #[cfg(not(windows))]
    {
        part == "node_modules"
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod persistent_tests;
