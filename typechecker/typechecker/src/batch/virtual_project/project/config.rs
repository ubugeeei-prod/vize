//! `VirtualProject` configuration: generation options, declaration roots, and
//! virtual module aliases carried into virtual-TS generation.

use std::path::{Path, PathBuf};

use rayon::prelude::*;

use vize_atelier_core::TemplateSyntaxMode;

use crate::batch::source_policy::SourceFilePolicy;
use crate::virtual_ts::{VirtualTsCheckOptions, VirtualTsOptions};

use super::super::{VirtualProject, project_options::ProjectVirtualTsOptions};

impl VirtualProject {
    pub(crate) fn scope_editor_namespace(&mut self, storage_root: &Path, identity: u64) {
        debug_assert!(self.virtual_files.is_empty());
        debug_assert!(self.package_routes.is_empty());
        self.virtual_root = super::super::identity::project_virtual_root_with_identity(
            storage_root,
            &self.project_root,
            identity,
        );
        self._cache_usage_lock = super::super::cache_gc::acquire_usage_lock(&self.virtual_root);
    }

    /// Initial batch bindings carry source authority but no virtual artifacts.
    pub(crate) fn scope_batch_namespace(&mut self, storage_root: &Path) {
        debug_assert!(self.virtual_files.is_empty());
        debug_assert!(self.package_shadow_files.is_empty());
        debug_assert!(self.materialized_package_links.is_empty());
        self.virtual_root = super::super::identity::project_virtual_root_with_identity(
            storage_root,
            &self.project_root,
            0,
        );
        self._cache_usage_lock = super::super::cache_gc::acquire_usage_lock(&self.virtual_root);
    }

    pub(crate) fn use_effective_tsconfig_for_source(&mut self, source_path: &Path) {
        let Some(shell) = self.resolved_tsconfig_path() else {
            return;
        };
        let effective = super::super::tsconfig_gen::references::effective_config_for_source(
            &shell,
            source_path,
        );
        self.set_tsconfig_path(Some(effective));
    }

    pub(crate) fn effective_tsconfig_path(&self) -> Option<PathBuf> {
        self.resolved_tsconfig_path()
    }

    /// One walk's imported-type snapshot, bound to the program's tsconfig so
    /// imported prop types resolve `paths` aliases the way the checker does.
    pub(in crate::batch::virtual_project) fn runtime_prop_resolve_cache(
        &self,
    ) -> super::super::setup_props::RuntimePropResolveCache {
        super::super::setup_props::RuntimePropResolveCache::for_tsconfig(
            self.resolved_tsconfig_path().as_deref(),
            &self.linked_sources,
        )
    }

    /// Set the tsconfig path to extend.
    pub fn set_tsconfig_path(&mut self, tsconfig_path: Option<PathBuf>) {
        self.tsconfig_path = tsconfig_path.map(vize_carton::path::normalize_windows_verbatim_path);
        self.refresh_tsconfig_diagnostic_options();
        self.source_policy = self.resolve_source_file_policy();
        self.alias_rewrite_policy = self.resolve_alias_rewrite_policy();
        self.refresh_vue_compiler_options();
    }

    pub(crate) fn source_file_policy(&self) -> SourceFilePolicy {
        self.source_policy
    }

    /// Re-read the effective compiler configuration after a watcher reports an
    /// input in the governing tsconfig/extends/reference chain.  Callers still
    /// own the graph rebuild: changing `paths`, package conditions, or JS
    /// membership is a topology event, not an in-place option tweak.
    pub(crate) fn refresh_compiler_configuration(&mut self) {
        self.refresh_tsconfig_diagnostic_options();
        self.source_policy = self.resolve_source_file_policy();
        self.alias_rewrite_policy = self.resolve_alias_rewrite_policy();
        self.refresh_vue_compiler_options();
        self.mark_incremental_config_file();
        self.mark_incremental_link_topology();
    }

    pub(crate) fn configuration_inputs_changed(&self, changed: &[PathBuf]) -> bool {
        let inputs = self.governing_config_paths();
        changed.iter().any(|path| {
            let logical = if path.is_absolute() {
                path.clone()
            } else {
                self.project_root.join(path)
            };
            let canonical = crate::package_route::stamp::canonicalize_changed_path(&logical);
            inputs.iter().any(|input| {
                input == &logical
                    || input == &canonical
                    || crate::package_route::stamp::canonicalize_changed_path(input) == canonical
            })
        })
    }

    pub(super) fn resolve_source_file_policy(&self) -> SourceFilePolicy {
        let Some(tsconfig_path) = self.resolved_tsconfig_path() else {
            return SourceFilePolicy::default();
        };
        self.load_compiler_options(Some(tsconfig_path.as_path()))
            .ok()
            .as_ref()
            .map(SourceFilePolicy::from_compiler_options)
            .unwrap_or_default()
    }

    /// Whether TypeScript diagnostics landing in `virtual_path` must be dropped:
    /// the file did not parse, or it is a JavaScript SFC and the project does
    /// not enable `checkJs`.
    pub(crate) fn skips_typescript_diagnostics(&self, virtual_path: &Path) -> bool {
        let canonical = self
            .package_shadow_files
            .get(virtual_path)
            .map_or(virtual_path, PathBuf::as_path);
        (!self.source_policy.checks_javascript()
            && self.unchecked_javascript_files.contains(canonical))
            || self.is_unparsed_source(canonical)
    }

    /// Set the shared virtual TS options.
    pub fn set_virtual_ts_options(&mut self, options: VirtualTsOptions) {
        self.virtual_ts_options = ProjectVirtualTsOptions::new(options);
    }

    /// Name the `declare const` auto-import stubs whose framework declaration
    /// is a `declare global` augmentation of a module.
    ///
    /// TypeScript merges every script global ahead of any global augmentation,
    /// so these stubs are written as augmentations: one that the program loads
    /// earlier keeps the name, as it does under tsc.
    pub fn set_global_augmentation_names(
        &mut self,
        names: impl IntoIterator<Item = vize_carton::String>,
    ) {
        self.ambient_order.global_augmentation_names = names.into_iter().collect();
    }

    pub(crate) fn set_virtual_ts_check_options(&mut self, options: VirtualTsCheckOptions) {
        // Execution switches must not reset options resolved from tsconfig.
        self.virtual_ts_check_options.check_props = options.check_props;
        self.virtual_ts_check_options.check_template_bindings = options.check_template_bindings;
        self.virtual_ts_check_options.check_emits = options.check_emits;
    }

    pub(crate) fn set_package_routes(
        &mut self,
        routes: impl IntoIterator<Item = crate::PackageRouteBinding>,
    ) {
        let resolution = self.package_resolution_settings();
        let mut resolver = self
            .package_route_resolver
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let contexts = routes
            .into_iter()
            .map(|mut binding| {
                let (context, context_inputs) = resolution.context(
                    &mut resolver,
                    &binding.importer_path,
                    binding.occurrence_mode,
                );
                binding.context = context;
                (binding, context_inputs)
            })
            .collect::<Vec<_>>();
        drop(resolver);
        // Each binding carries every input its lookup consulted; sorting them
        // is independent per binding, in binding order.
        let bindings = contexts
            .into_par_iter()
            .map(|(mut binding, context_inputs)| {
                binding
                    .invalidation_paths
                    .extend(resolution.input_paths().iter().cloned());
                binding.invalidation_paths.extend(context_inputs);
                binding
                    .invalidation_paths
                    .push(binding.importer_path.clone());
                vize_carton::path::sort_dedup_paths(&mut binding.invalidation_paths);
                binding
            })
            .collect::<Vec<_>>();
        self.replace_package_route_bindings(bindings);
        self.package_routes_need_refresh = false;
        self.package_route_refresh_keys.clear();
    }

    // VirtualProject and its editor/check-server owners have independent
    // lifetimes, while the resolver must retain one shared cache identity.
    #[expect(clippy::disallowed_types, reason = "shared across threads")]
    pub(crate) fn set_package_route_resolver(&mut self, resolver: crate::PackageRouteResolver) {
        self.package_route_resolver = std::sync::Arc::new(std::sync::Mutex::new(resolver));
    }

    pub(crate) fn set_declaration_roots(&mut self, paths: &[PathBuf]) {
        let roots = paths
            .par_iter()
            .filter(|path| path.is_file())
            .map(|path| vize_carton::path::canonicalize_non_verbatim(path))
            .collect::<Vec<_>>()
            .into_iter()
            .collect();
        if self.declaration_roots.as_ref() != Some(&roots) {
            self.mark_incremental_config_file();
        }
        self.declaration_roots = Some(roots);
    }

    /// Set declaration roots from discovery that already verified and
    /// canonicalized every source path.
    pub(crate) fn set_prevalidated_declaration_roots(&mut self, canonical_paths: &[PathBuf]) {
        let roots = canonical_paths.iter().cloned().collect();
        if self.declaration_roots.as_ref() != Some(&roots) {
            self.mark_incremental_config_file();
        }
        self.declaration_roots = Some(roots);
    }

    pub(crate) fn is_declaration_root(&self, original_path: &Path) -> bool {
        self.declaration_roots
            .as_ref()
            .is_none_or(|roots| roots.contains(original_path))
    }

    pub(crate) fn set_component_declaration_names(&mut self, enabled: bool) {
        self.virtual_ts_check_options.component_declaration_names = enabled;
    }

    pub(crate) fn set_options_api(&mut self, enabled: bool) {
        self.options_api = enabled;
    }

    pub(crate) fn set_legacy_vue2(&mut self, enabled: bool) {
        self.legacy_vue2 = enabled;
    }

    /// Enable opt-in type-checking of `.jsx`/`.tsx` Vue components (#1497).
    pub(crate) fn set_jsx_typecheck(&mut self, enabled: bool) {
        self.jsx_typecheck = enabled;
    }

    pub(crate) fn set_module_augmentation_probe(
        &mut self,
        probe: crate::batch::ModuleAugmentationProbe,
    ) {
        self.module_augmentation_probe = Some(probe);
    }

    pub(crate) fn module_augmentation_probe(
        &self,
    ) -> Option<&super::super::ModuleAugmentationCheck> {
        self.module_augmentation_probe.as_deref()
    }

    /// Set the configured Vue dialect (default [`VueVersion::V3`]).
    ///
    /// Carried into virtual-TS generation for dialect-aware instance and helper
    /// typing while keeping default-V3 output stable.
    pub(crate) fn set_dialect(&mut self, dialect: vize_carton::config::VueVersion) {
        self.dialect = dialect;
    }

    /// The program-wide preamble this project materializes.
    pub(crate) fn shared_helpers_preamble(&self) -> &'static str {
        if self.uses_props_fallback() {
            crate::virtual_ts::SHARED_PREAMBLE_DTS
        } else {
            crate::virtual_ts::SHARED_PREAMBLE_STRICT_DTS
        }
    }

    pub(crate) fn uses_shared_helpers(&self) -> bool {
        // Plain authored scripts and declarations need no Vue preamble. It
        // references vite/client and would add ambient asset types even when
        // the project's own compilerOptions.types is empty.
        (self.shared_helper_source_count > 0) && self.hoists_shared_preamble()
    }

    pub(super) fn hoists_shared_preamble(&self) -> bool {
        self.experimental_patterned_template
            || (!self.legacy_vue2
                && !matches!(
                    self.dialect,
                    vize_carton::config::VueVersion::V2 | vize_carton::config::VueVersion::V2_7
                ))
    }

    pub(crate) fn set_template_syntax(&mut self, template_syntax: TemplateSyntaxMode) {
        self.template_syntax = template_syntax;
    }

    pub(crate) fn set_experimental_in_tag_comments(&mut self, enabled: bool) {
        self.experimental_in_tag_comments = enabled;
    }

    pub(crate) fn set_experimental_patterned_template(&mut self, enabled: bool) {
        self.experimental_patterned_template = enabled;
    }

    pub(crate) fn set_experimental_strict_slot_children(&mut self, enabled: bool) {
        self.experimental_strict_slot_children = enabled;
    }

    /// Keep the authored path of sources selected through these links.
    pub(crate) fn set_linked_sources(
        &mut self,
        linked: vize_carton::typescript_ownership::LinkedSources,
    ) {
        self.linked_sources = linked;
    }

    pub(crate) fn linked_sources(&self) -> &vize_carton::typescript_ownership::LinkedSources {
        &self.linked_sources
    }

    /// The path that identifies `path` in this program.
    #[inline]
    pub(in crate::batch) fn source_identity(&self, path: &Path) -> PathBuf {
        self.linked_sources.identity(path)
    }

    /// Get the project root.
    pub fn project_root(&self) -> &Path {
        &self.project_root
    }

    /// Resolve Canon's runtime packages from the package owning the program.
    ///
    /// The project root widens to cover a sibling source the program imports,
    /// and that common ancestor can install no `vue`. Every in-package source
    /// still resolves the package's own `vue`, so the mirror's runtime link
    /// must name the same realpath or `Ref` gains a second declaration.
    pub fn set_runtime_root(&mut self, runtime_root: &Path) {
        self.runtime_root = Some(vize_carton::path::canonicalize_non_verbatim(runtime_root));
    }

    /// Where Canon's runtime `vue`/`vite` resolution starts.
    pub(crate) fn runtime_package_root(&self) -> &Path {
        self.runtime_root.as_deref().unwrap_or(&self.project_root)
    }

    /// Get the virtual root.
    pub fn virtual_root(&self) -> &Path {
        &self.virtual_root
    }
}

#[cfg(test)]
mod reference_helpers;
#[cfg(test)]
mod runtime_root_tests;
