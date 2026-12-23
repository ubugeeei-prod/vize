//! TypeChecker trait and BatchTypeChecker implementation.

use std::path::{Path, PathBuf};

use vize_carton::{FxHashMap, String as CompactString};

use super::Diagnostic;
use super::error::{CorsaError, CorsaResult};
use super::executor::CorsaExecutor;
use super::virtual_project::VirtualProject;
use crate::virtual_ts::{VirtualTsCheckOptions, VirtualTsOptions};

mod declarations;
mod denied_javascript;
mod diagnostic_paths;
mod generic_private_names;
mod incremental;
mod installed_sources;
mod installed_storage;
mod metrics;
mod paths;
mod registered;
mod result;
mod source_overrides;
pub use declarations::{DeclarationEmitOptions, DeclarationEmitResult, DeclarationOutput};
pub use metrics::IncrementalCheckMetrics;
use paths::{IncrementalPaths, collect_explicit_path_snapshot, collect_project_path_snapshot};

/// Result of type checking.
#[derive(Debug, Default)]
pub struct TypeCheckResult {
    /// Diagnostics from type checking.
    pub diagnostics: Vec<Diagnostic>,
    /// Exit code from the Corsa process.
    pub exit_code: i32,
    /// Whether type checking succeeded.
    pub success: bool,
}

/// Options for a project-backed batch type checker.
#[derive(Debug, Clone, Default)]
pub struct BatchTypeCheckerOptions {
    /// Explicit tsconfig path to extend for the materialized project.
    pub tsconfig_path: Option<PathBuf>,
    /// Shared Vue virtual TS options.
    pub virtual_ts_options: VirtualTsOptions,
}

/// Trait for type checking.
pub trait TypeChecker: Send + Sync {
    /// Check the entire project.
    fn check_project(&self) -> CorsaResult<TypeCheckResult>;

    /// Check a single file.
    fn check_file(&self, path: &Path, content: &str) -> CorsaResult<Vec<Diagnostic>>;

    /// Re-check a scanned project after source files changed.
    ///
    /// The result must observe the latest on-disk contents and include
    /// diagnostics from dependents, not only the changed files themselves.
    ///
    /// This is a low-level, Corsa-facing embedding API; it currently has no
    /// in-tree production consumer. Vize rebuilds the scanned virtual sources
    /// and sends their materialized delta to the persistent Corsa project
    /// session. Corsa, rather than a duplicate Vize dependency graph, owns
    /// dependency-aware invalidation. Use
    /// [`BatchTypeChecker::incremental_metrics`] to measure session reuse,
    /// refresh scope, diagnostic requests, and CLI degradation.
    fn check_incremental(&mut self, changed: &[PathBuf]) -> CorsaResult<TypeCheckResult>;
}

/// Batch type checker using the Corsa CLI.
pub struct BatchTypeChecker {
    /// Virtual project.
    project: VirtualProject,
    /// Corsa executor.
    executor: CorsaExecutor,
    /// Whether the project has been scanned.
    scanned: bool,
    /// Number of parallel Corsa CLI processes; `None` auto-tunes.
    server_count: Option<usize>,
    /// Source membership carried across incremental checks.
    incremental_paths: IncrementalPaths,
    // Dropped after the executor, so live sessions cannot outlast their files.
    owned_storage: Option<installed_storage::InstalledStorage>,
    persistent_storage_owner: Option<installed_sources::PersistentStorageOwner>,
    // Owner and context leases both outlive the executor.
    _persistent_storage_leases: Option<(std::fs::File, std::fs::File)>,
    /// Another program's emitted declarations, mirrored once the scan has
    /// settled this project's mirror root (#12102).
    foreign_declarations: Vec<(PathBuf, PathBuf)>,
}

impl BatchTypeChecker {
    /// Maximum number of programs that may check at the default width while
    /// their checker pools remain inside one machine budget. An explicit
    /// checker width leaves program concurrency under caller control.
    pub fn program_concurrency_limit(programs: usize, checker_count: Option<usize>) -> usize {
        CorsaExecutor::program_concurrency_limit(programs, checker_count)
    }

    #[cfg(test)]
    pub(crate) fn native_project_paths_for_test(&self) -> (PathBuf, PathBuf) {
        (
            self.project.virtual_root().to_path_buf(),
            self.project.generated_tsconfig_path(),
        )
    }

    #[cfg(all(test, unix))]
    pub(crate) fn preserve_native_event_navigation_for_test(&mut self) {
        self.project.set_editor_document_options(
            super::virtual_project::VueDocumentVirtualTsOptions {
                preserve_event_navigation: true,
                ..Default::default()
            },
        );
    }

    /// Set the number of parallel Corsa CLI processes the project check is
    /// partitioned across. `None` (the default) auto-tunes from the machine
    /// width and the number of registered Vue files.
    pub fn set_server_count(&mut self, servers: Option<usize>) {
        self.server_count = servers;
    }

    /// See [`VirtualProject::set_global_augmentation_names`].
    pub fn set_global_augmentation_names(
        &mut self,
        names: impl IntoIterator<Item = vize_carton::String>,
    ) {
        self.project.set_global_augmentation_names(names);
    }

    /// Preserve the configured order of explicit source roots in the native program.
    pub fn set_program_root_order(&mut self, paths: impl IntoIterator<Item = PathBuf>) {
        self.project.set_program_root_order(paths);
    }

    /// Set the checker workers within each CLI process. Defaults to the deterministic width.
    pub fn set_checker_count(&mut self, count: Option<usize>) {
        self.executor.set_checker_count(count);
    }

    /// Size the default checker width for this program against the number of
    /// programs that its caller will check concurrently.
    pub fn set_program_concurrency(&mut self, count: usize) {
        self.executor.set_program_concurrency(count);
    }

    /// Resolve Vue 3 Options API template bindings (opt-in, standard build).
    pub fn enable_options_api(&mut self) {
        self.project.set_options_api(true);
    }

    /// Enable Vue 2.7 / Nuxt 2 Options API compatibility for generated virtual
    /// files (implies Options API binding resolution plus Nuxt 2 globals).
    pub fn enable_legacy_vue2(&mut self) {
        self.project.set_legacy_vue2(true);
    }

    /// Enable opt-in type-checking of `.jsx`/`.tsx` Vize components (#1497).
    ///
    /// Off by default so mixed Vue/React repositories do not accidentally route
    /// React `.tsx` through the Vue JSX checker. When enabled, `.jsx`/`.tsx`
    /// route through the Vize JSX virtual-TS path instead of the verbatim React
    /// passthrough.
    pub fn enable_jsx_typecheck(&mut self) {
        self.project.set_jsx_typecheck(true);
    }

    /// Name each authored component type for declaration consumers. Enable
    /// before scanning a program whose declarations will be emitted; checking
    /// alone keeps the cheaper anonymous type.
    pub fn enable_component_declaration_names(&mut self) {
        self.project.set_component_declaration_names(true);
    }

    /// Keep sources whose bare imports load a module augmentation visible to
    /// every CLI shard. Without a probe only sources that declare one do.
    pub fn set_module_augmentation_probe(&mut self, probe: crate::batch::ModuleAugmentationProbe) {
        self.project.set_module_augmentation_probe(probe);
    }

    /// Configure which virtual TypeScript checks are generated for Vue files.
    pub fn set_virtual_ts_checks(
        &mut self,
        check_props: bool,
        check_template_bindings: bool,
        check_emits: bool,
    ) {
        self.project
            .set_virtual_ts_check_options(VirtualTsCheckOptions {
                check_props,
                check_template_bindings,
                check_emits,
                ..Default::default()
            });
    }

    /// The program declares the global `useTemplateRef` as Vue's own export,
    /// so an unimported call is Vue's composable unless the project's
    /// `composables.useTemplateRef` says otherwise.
    pub fn set_ambient_vue_template_ref(&mut self, declared: bool) {
        self.project.set_ambient_vue_template_ref(declared);
    }

    /// The program's `#imports` module re-exports Vue's `useTemplateRef`, so
    /// a named import of it from that alias is Vue's composable.
    pub fn set_imports_alias_vue_template_ref(&mut self, reexported: bool) {
        self.project.set_imports_alias_vue_template_ref(reexported);
    }

    /// Preserve importer-scoped package identities in the virtual project.
    pub fn set_package_routes(
        &mut self,
        routes: impl IntoIterator<Item = crate::PackageRouteBinding>,
    ) {
        self.project.set_package_routes(routes);
    }

    /// Reuse the route-discovery cache that produced the supplied bindings.
    pub fn set_package_route_resolver(&mut self, resolver: crate::PackageRouteResolver) {
        self.project.set_package_route_resolver(resolver);
    }

    /// Configure template syntax compatibility for Vue template parsing.
    pub fn set_template_syntax(&mut self, template_syntax: vize_atelier_core::TemplateSyntaxMode) {
        self.project.set_template_syntax(template_syntax);
    }

    /// Enable experimental Vue in-tag comments for template parsing.
    pub fn set_experimental_in_tag_comments(&mut self, enabled: bool) {
        self.project.set_experimental_in_tag_comments(enabled);
    }

    /// Enable experimental RFC 823 patterned template type checking.
    pub fn set_experimental_patterned_template(&mut self, enabled: bool) {
        self.project.set_experimental_patterned_template(enabled);
    }

    /// Enable experimental strict checking of provided slot child types.
    pub fn set_experimental_strict_slot_children(&mut self, enabled: bool) {
        self.project.set_experimental_strict_slot_children(enabled);
    }

    /// Set the configured Vue dialect (`vue.version`; default
    /// [`VueVersion::V3`](vize_carton::config::VueVersion::V3)).
    ///
    /// Threaded into virtual-TS generation so canon can emit dialect-aware
    /// instance types.
    pub fn set_dialect(&mut self, dialect: vize_carton::config::VueVersion) {
        self.project.set_dialect(dialect);
    }

    /// Scan an explicit set of project files.
    ///
    /// The underlying virtual project parallelizes registration for multi-file
    /// batches, so callers should prefer passing the whole discovered input set
    /// rather than looping over `register_path` themselves. That keeps SFC parse
    /// and virtual-TS generation CPU-bound instead of serializing every file on
    /// the batch checker.
    pub fn scan_paths(&mut self, paths: &[PathBuf]) -> CorsaResult<()> {
        self.scan_paths_with_overrides(paths, &FxHashMap::default())
    }

    /// Scan explicit files and report diagnostics for the same canonical set.
    ///
    /// The check server uses this combined entry point so its cold request does
    /// one filesystem validation and realpath pass per source instead of
    /// rediscovering both identities when it installs the diagnostic filter.
    pub(crate) fn scan_paths_with_diagnostics(&mut self, paths: &[PathBuf]) -> CorsaResult<()> {
        let (valid_paths, canonical_paths) =
            collect_explicit_path_snapshot(paths, self.project.linked_sources()).into_parts();
        self.scan_explicit_snapshot(valid_paths, canonical_paths, true, &FxHashMap::default())
    }

    fn scan_explicit_snapshot(
        &mut self,
        valid_paths: Vec<&Path>,
        canonical_paths: Vec<PathBuf>,
        install_diagnostic_paths: bool,
        overrides: &FxHashMap<PathBuf, CompactString>,
    ) -> CorsaResult<()> {
        self.scope_initial_installed_sources(&valid_paths, &canonical_paths)?;
        self.project
            .register_foreign_declarations(&self.foreign_declarations)?;
        let previous_sources = self.project.registered_original_paths_sorted();
        self.project
            .set_prevalidated_declaration_roots(&canonical_paths);
        let scoped_overrides =
            self.register_explicit_paths(valid_paths, &canonical_paths, overrides)?;
        self.project.register_package_route_targets()?;
        // Out-of-root workspace files reachable through imports register too,
        // so their consumers keep real types instead of the ambient stub
        // (#3887).
        if scoped_overrides.is_empty() {
            self.project.register_reachable_dependencies()?;
        } else {
            self.project
                .register_reachable_dependencies_with_overlays(&scoped_overrides)?;
        }
        self.project.prune_unowned_sources(previous_sources);
        self.project.finalize_package_routes()?;
        if install_diagnostic_paths {
            self.project
                .set_prevalidated_diagnostic_paths(&canonical_paths);
        }
        self.scanned = true;
        self.incremental_paths
            .after_explicit_scan(&self.project, canonical_paths);
        Ok(())
    }

    /// Scan the project for source files.
    pub fn scan_project(&mut self) -> CorsaResult<()> {
        let (paths, canonical_paths) =
            collect_project_path_snapshot(&self.project, self.project.source_file_policy())?
                .into_parts();
        self.scope_initial_installed_sources(&paths, &canonical_paths)?;
        self.project
            .register_foreign_declarations(&self.foreign_declarations)?;
        self.project
            .set_prevalidated_declaration_roots(&canonical_paths);
        self.project
            .register_scanned_paths(&paths, &canonical_paths)?;
        self.project.register_package_route_targets()?;
        // Same reachability pass as `scan_paths`: imports that leave the
        // project root register instead of falling back to the stub (#3887).
        self.project.register_reachable_dependencies()?;
        self.project.ensure_included_sources()?;
        self.project.finalize_package_routes()?;
        self.scanned = true;
        self.incremental_paths
            .after_project_scan(&self.project, canonical_paths);
        Ok(())
    }

    /// Register tsconfig `include` sources the file walk did not hand to
    /// `scan_paths`. Explicit subset scans do not call this.
    pub fn ensure_included_sources(&mut self) -> CorsaResult<()> {
        self.project.ensure_included_sources()
    }

    /// Register diagnosed paths that exist as project sources and were never
    /// mirrored. `node_modules` paths stay out; TypeScript loads those itself.
    pub fn adopt_diagnostic_sources(
        &mut self,
        paths: impl IntoIterator<Item = PathBuf>,
    ) -> CorsaResult<()> {
        self.project.adopt_diagnostic_sources(paths)
    }

    /// Keep the authored path of sources the program selects through a link,
    /// as TypeScript does. Set before the scan.
    pub fn set_linked_sources(&mut self, linked: vize_carton::typescript_ownership::LinkedSources) {
        self.project.set_linked_sources(linked);
    }

    /// Mirror another program's emitted declarations in place of the sources
    /// they describe. They register during the scan, once installed-source
    /// scoping has settled the mirror root. See
    /// [`VirtualProject::register_foreign_declarations`].
    pub fn set_foreign_declarations(&mut self, declarations: Vec<(PathBuf, PathBuf)>) {
        self.foreign_declarations = declarations;
    }

    /// The declarations a mirror-layout [`Self::emit_declarations`] produced
    /// for this program's own sources, keyed by authored source path.
    pub fn emitted_mirror_declarations(&self, out_dir: &Path) -> Vec<(PathBuf, PathBuf)> {
        self.project.emitted_mirror_declarations(out_dir)
    }

    /// For a process that exits right after: release what outlives it (native
    /// sessions, installed storage, leases and the cache usage lock) in the
    /// order a drop would, and leave the in-memory project unfreed. Freeing a
    /// large project is a measurable part of a one-shot check's tail, and the
    /// exit returns its memory anyway. A host that keeps running must drop
    /// the checker instead.
    pub fn release_for_exit(self) {
        let Self {
            project,
            executor,
            owned_storage,
            persistent_storage_owner,
            _persistent_storage_leases: persistent_storage_leases,
            ..
        } = self;
        drop(executor);
        drop(owned_storage);
        drop(persistent_storage_owner);
        drop(persistent_storage_leases);
        project.release_for_exit();
    }

    /// The directory this checker materializes into.
    pub fn virtual_root(&self) -> &Path {
        self.project.virtual_root()
    }

    /// Get the number of registered files.
    pub fn file_count(&self) -> usize {
        self.project.file_count()
    }

    /// Access the materialized virtual files in deterministic order.
    pub fn virtual_files(&self) -> Vec<&super::virtual_project::VirtualFile> {
        self.project.virtual_files_sorted()
    }

    /// Access the shared helpers preamble when this checker generated one.
    pub fn shared_helpers_preamble(&self) -> Option<&'static str> {
        self.project
            .uses_shared_helpers()
            .then(|| self.project.shared_helpers_preamble())
    }

    /// Emit declaration files for the scanned project.
    pub fn emit_declarations(
        &self,
        options: &DeclarationEmitOptions,
    ) -> CorsaResult<DeclarationEmitResult> {
        if !self.scanned {
            return Err(CorsaError::NotInitialized);
        }

        self.executor.emit_declarations(&self.project, options)
    }
}

impl TypeChecker for BatchTypeChecker {
    fn check_project(&self) -> CorsaResult<TypeCheckResult> {
        if !self.scanned {
            return Err(CorsaError::NotInitialized);
        }

        self.check_registered_project(&self.project)
    }

    fn check_file(&self, path: &Path, content: &str) -> CorsaResult<Vec<Diagnostic>> {
        // Create a temporary project with just this file
        let project_root = path.parent().unwrap_or(Path::new("."));
        let mut temp_project = VirtualProject::new(project_root)?;
        temp_project.register_path_with_content(path, content)?;
        temp_project.register_reachable_dependencies()?;

        let result = self.executor.check(&temp_project)?;
        Ok(registered::finish_registered_result(result, &temp_project)?.diagnostics)
    }

    fn check_incremental(&mut self, changed: &[PathBuf]) -> CorsaResult<TypeCheckResult> {
        if !self.scanned {
            return Err(CorsaError::NotInitialized);
        }
        if changed.is_empty() {
            return self.check_project();
        }

        self.check_incremental_snapshot(changed)
    }
}

impl BatchTypeChecker {
    /// Check the registered project through one retained native project session.
    ///
    /// Long-lived hosts use this instead of the CLI-first fallback ladder so
    /// unchanged requests reuse TypeScript's project state.
    pub fn check_persistent_project(&mut self) -> CorsaResult<TypeCheckResult> {
        if !self.scanned {
            return Err(CorsaError::NotInitialized);
        }
        self.check_registered_project_incremental()
    }

    fn check_registered_project(&self, project: &VirtualProject) -> CorsaResult<TypeCheckResult> {
        let result = self
            .executor
            .check_with_servers(project, self.server_count)?;
        registered::finish_registered_result(result, project)
    }

    fn check_registered_project_incremental(&mut self) -> CorsaResult<TypeCheckResult> {
        let result = self
            .executor
            .check_incremental_session(&mut self.project, self.server_count)?;
        registered::finish_registered_result(result, &self.project)
    }
}

#[expect(
    clippy::disallowed_macros,
    reason = "insta snapshots expand to format!"
)]
#[expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#[expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#[cfg(test)]
mod tests;
