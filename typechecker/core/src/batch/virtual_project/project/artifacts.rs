//! Per-authored-source artifact ownership inside a persistent virtual project.

use std::path::{Path, PathBuf};

use crate::batch::error::{CorsaError, CorsaResult};

use super::super::art_usage::apply_musea_art_globals;
use super::super::build::RegisteredFile;
use super::super::javascript_sfc::javascript_twin_sfc;
use super::super::{SourceArtifacts, VirtualFile, VirtualProject};

impl VirtualProject {
    pub(in crate::batch::virtual_project) fn is_package_route_path(&self, path: &Path) -> bool {
        self.package_route_source_paths.contains_key(path)
    }

    pub(super) fn absorb_registered_file(&mut self, registered: RegisteredFile) -> CorsaResult<()> {
        self.absorb_registered_file_with_canonical(registered, None)
    }

    /// `canonical` is the caller's `canonicalize_non_verbatim` of the original path.
    pub(super) fn absorb_registered_file_with_canonical(
        &mut self,
        registered: RegisteredFile,
        canonical: Option<PathBuf>,
    ) -> CorsaResult<()> {
        if self
            .virtual_files
            .get(&registered.file.virtual_path)
            .is_some_and(|existing| is_owner_collision(existing, &registered.file))
        {
            // Refuse the real collision before changing either source owner,
            // counters, diagnostics, mappings or retirement candidates.
            return Err(CorsaError::PathError {
                path: registered.file.original_path.clone(),
            });
        }
        let shared_helpers_before = self.uses_shared_helpers();
        let props_fallback_before = self.uses_props_fallback();
        self.incremental_source_nodes_rebuilt += 1;
        #[cfg(any(test, feature = "test-support"))]
        {
            self.source_registration_count += 1;
        }
        let original_path = registered.file.original_path.clone();
        let canonical = canonical.unwrap_or_else(|| self.source_identity(&original_path));
        let previous_materialized =
            self.remove_registered_source_with_canonical(&original_path, &canonical);
        if registered.typed_router_import {
            self.typed_router
                .import_files
                .insert(registered.file.virtual_path.clone());
        }
        let auto_import_count = self.virtual_ts_options.auto_import_stubs.len();
        let mut artifacts = SourceArtifacts {
            canonical_original: canonical.clone(),
            observes_javascript_twins: registered.observes_javascript_twins,
            diagnostic_route: registered.diagnostic_route,
            empty_module_exports: registered.empty_module_exports,
            module_exports: registered.module_exports,
            star_projection: registered.star_projection,
            authored_vue_ts_specifiers: registered.authored_vue_ts_specifiers,
            dependency_syntax_facts: registered.dependency_syntax_facts,
            // Only a batch keeps a registration's parse for its later passes.
            rewrite_syntax: registered
                .rewrite_syntax
                .filter(|_| self.editor_document_options.is_none()),
            ..Default::default()
        };
        self.virtual_ts_options.add_stubs(|options| {
            apply_musea_art_globals(&registered.file.original_path, options);
        });
        self.diagnostics.extend(registered.diagnostics);
        self.original_index.insert(
            registered.file.original_path.clone(),
            registered.file.virtual_path.clone(),
        );
        if let Some(original_content) = registered.original_content {
            self.original_contents
                .insert(registered.file.virtual_path.clone(), original_content);
        }
        if registered.pre_rewrite_code {
            self.pre_rewrite_sources
                .insert(registered.file.virtual_path.clone());
        } else {
            self.pre_rewrite_sources
                .remove(&registered.file.virtual_path);
        }
        self.props_fallback_files
            .remove(&registered.file.virtual_path);
        if registered.props_fallback {
            self.props_fallback_files
                .insert(registered.file.virtual_path.clone());
        }
        self.reconcile_props_fallback(props_fallback_before);
        // Re-registration must refresh the classification, not accumulate it.
        self.unchecked_javascript_files
            .remove(&registered.file.virtual_path);
        if registered.unchecked_javascript {
            self.unchecked_javascript_files
                .insert(registered.file.virtual_path.clone());
        }
        for (virtual_path, original_path) in registered.passthrough_files {
            if !self.virtual_files.contains_key(&virtual_path) {
                artifacts.passthrough_paths.push(virtual_path.clone());
                self.passthrough_files.insert(virtual_path, original_path);
            }
        }
        for file in registered.extra_virtual_files {
            artifacts.virtual_paths.push(file.virtual_path.clone());
            self.passthrough_files.remove(&file.virtual_path);
            self.replace_virtual_file(file);
        }
        artifacts
            .virtual_paths
            .push(registered.file.virtual_path.clone());
        self.passthrough_files.remove(&registered.file.virtual_path);
        // `original_index` maps this source to its own virtual path (inserted above).
        let canonical_virtual = registered.file.virtual_path.clone();
        self.replace_virtual_file(registered.file);
        self.index_canonical_package_source(canonical, &canonical_virtual);
        self.mark_package_shadow_source_changed(&canonical_virtual);
        artifacts.virtual_paths.sort();
        artifacts.virtual_paths.dedup();
        artifacts.passthrough_paths.sort();
        artifacts.passthrough_paths.dedup();
        let mut new_materialized = artifacts
            .virtual_paths
            .iter()
            .chain(artifacts.passthrough_paths.iter())
            .cloned()
            .collect::<Vec<_>>();
        new_materialized.sort();
        for path in &new_materialized {
            self.track_materialized_link_path(path);
        }
        self.source_artifacts.insert(original_path, artifacts);
        self.incremental_materialized_candidates
            .extend(new_materialized.iter().cloned());
        let mut previous_shape = previous_materialized;
        previous_shape.sort();
        if previous_shape != new_materialized {
            self.mark_incremental_config_file();
            if new_materialized
                .iter()
                .any(|path| super::super::jsx_codegen::is_lowered_javascript_path(path))
            {
                self.mark_incremental_stub_files();
            }
        }
        self.reconcile_shared_helper_membership(shared_helpers_before);
        if auto_import_count != self.virtual_ts_options.auto_import_stubs.len() {
            self.mark_incremental_stub_files();
        }
        Ok(())
    }

    fn replace_virtual_file(&mut self, file: VirtualFile) {
        self.shared_helper_source_count += usize::from(file.source_map.sfc_map.is_some());
        let previous = self.virtual_files.insert(file.virtual_path.clone(), file);
        self.shared_helper_source_count -=
            usize::from(previous.is_some_and(|file| file.source_map.sfc_map.is_some()));
    }

    pub(crate) fn uses_props_fallback(&self) -> bool {
        !self.props_fallback_files.is_empty()
    }

    /// Whether this exact projected source leaves `checkUnknownProps` off.
    ///
    /// The program-wide fallback declaration is shared, but diagnostic policy
    /// remains per source because an SFC compiler comment can override the
    /// project option.
    pub(crate) fn uses_props_fallback_for(&self, virtual_path: &Path) -> bool {
        self.props_fallback_files.contains(virtual_path)
    }

    fn reconcile_props_fallback(&mut self, before: bool) {
        if before != self.uses_props_fallback() {
            self.incremental_materialized_candidates
                .insert(self.shared_helpers_path());
        }
    }

    fn reconcile_shared_helper_membership(&mut self, before: bool) {
        if before != self.uses_shared_helpers() {
            self.incremental_materialized_candidates
                .insert(self.shared_helpers_path());
            self.mark_incremental_config_file();
        }
    }

    pub(crate) fn remove_registered_source(&mut self, original_path: &Path) -> Vec<PathBuf> {
        let before = self.uses_shared_helpers();
        let props_fallback_before = self.uses_props_fallback();
        let removed = self.remove_registered_source_inner(original_path);
        self.reconcile_props_fallback(props_fallback_before);
        self.reconcile_shared_helper_membership(before);
        removed
    }

    fn remove_registered_source_inner(&mut self, original_path: &Path) -> Vec<PathBuf> {
        let canonical = vize_carton::path::canonicalize_non_verbatim(original_path);
        self.remove_registered_source_with_canonical(original_path, &canonical)
    }

    fn remove_registered_source_with_canonical(
        &mut self,
        original_path: &Path,
        canonical: &Path,
    ) -> Vec<PathBuf> {
        let key = if self.source_artifacts.contains_key(original_path) {
            original_path
        } else {
            canonical
        };
        let Some(artifacts) = self.source_artifacts.remove(key) else {
            return Vec::new();
        };
        if let Some(canonical_virtual) = self.original_index.get(key).cloned() {
            self.mark_package_shadow_source_changed(&canonical_virtual);
        }
        self.remove_package_source_from_index(key);
        self.original_index.remove(key);
        self.diagnostics.retain(|diagnostic| diagnostic.file != key);
        let mut removed =
            Vec::with_capacity(artifacts.virtual_paths.len() + artifacts.passthrough_paths.len());
        for path in artifacts.virtual_paths {
            self.shared_helper_source_count -= usize::from(
                self.virtual_files
                    .remove(&path)
                    .is_some_and(|file| file.source_map.sfc_map.is_some()),
            );
            self.typed_router.import_files.remove(&path);
            self.original_contents.remove(&path);
            self.pre_rewrite_sources.remove(&path);
            self.unchecked_javascript_files.remove(&path);
            self.props_fallback_files.remove(&path);
            removed.push(path);
        }
        for path in artifacts.passthrough_paths {
            self.passthrough_files.remove(&path);
            removed.push(path);
        }
        self.incremental_materialized_candidates
            .extend(removed.iter().cloned());
        for path in &removed {
            self.untrack_materialized_link_path(path);
        }
        removed
    }
}

/// Whether `file` would take a JavaScript SFC's path from another source, or
/// the SFC would take it from an authored `App.vue.js` or `App.vue.jsx`.
fn is_owner_collision(existing: &VirtualFile, file: &VirtualFile) -> bool {
    let is_vue = |file: &VirtualFile| {
        file.original_path
            .extension()
            .is_some_and(|extension| extension == "vue")
    };
    existing.original_path != file.original_path
        && (super::super::module_projection::is_javascript_projection_path(&file.virtual_path)
            || javascript_twin_sfc(&file.virtual_path).is_some()
                && is_vue(existing) != is_vue(file))
}

#[cfg(test)]
mod javascript_collision_tests;

#[cfg(test)]
mod options_projection_tests;

#[cfg(test)]
mod pragma_projection_tests;
