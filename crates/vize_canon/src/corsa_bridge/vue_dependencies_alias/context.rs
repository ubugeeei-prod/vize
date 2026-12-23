//! Cached, importer-scoped routes for Vue editor virtual documents.

use std::path::{Path, PathBuf};

use vize_carton::{FxHashMap, String as CompactString};

use crate::batch::virtual_project::VirtualProject;
use crate::batch::virtual_project::dependency_scan::resolve_dependency;

mod build;
mod cache;
use cache::ContextFingerprint;
pub(in crate::corsa_bridge) use cache::SessionCache;
pub(in crate::corsa_bridge) use cache::recover_lock;
mod namespace;
mod prebuild;
mod prepare;
mod prepare_materialize;
mod revise;
mod routes;
mod template_ref_ownership;

// Project snapshots are shared by independent semantic requests in the
// process-wide bounded cache; a scoped borrow cannot represent that lifetime.
#[expect(clippy::disallowed_types, reason = "shared across threads")]
pub(in crate::corsa_bridge) struct PreparedAliasContext {
    context: std::sync::Arc<AliasContext>,
    /// An overlay epoch transition also synchronizes admitted open roots in
    /// the outgoing packet, independently of this host's immutable graph.
    pub(in crate::corsa_bridge) refresh_live_overlays: bool,
    pub(in crate::corsa_bridge) materialized_changes:
        crate::batch::virtual_project::MaterializedFileDelta,
    pub(in crate::corsa_bridge) source_catalog: crate::corsa_bridge::CorsaSourceCatalog,
}

impl PreparedAliasContext {
    /// This revision's leaves, each the catalog's own allocation when equal.
    #[expect(clippy::disallowed_types, reason = "catalog leaves are shared")]
    pub(in crate::corsa_bridge) fn shared_materialized_sources(
        &self,
    ) -> Vec<std::sync::Arc<super::super::vue_document::CorsaMaterializedSource>> {
        self.source_catalog.share(self.materialized_sources())
    }
}

impl std::ops::Deref for PreparedAliasContext {
    type Target = AliasContext;

    fn deref(&self) -> &Self::Target {
        &self.context
    }
}

/// The alias map for the host document's package, resolved once per open,
/// plus the materialized mirror the resolutions point into.
///
/// The checker resolves modules from the disk only — open in-memory documents
/// are never resolution targets — so first-party Vue imports must land on real
/// generated files. Package routes retain the importer in their key instead of
/// leaking into a global exact-specifier map.
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub(in crate::corsa_bridge) struct AliasContext {
    pub(in crate::corsa_bridge) project_root: PathBuf,
    pub(in crate::corsa_bridge) aliases: Vec<(std::string::String, std::string::String)>,
    pub(in crate::corsa_bridge) package_routes:
        FxHashMap<(PathBuf, CompactString), crate::PackageRoute>,
    route_inputs: Vec<PathBuf>,
    /// Live overlay members this revision registered again while building.
    refreshed_sources: Vec<PathBuf>,
    /// What the host contributes to the graph; equal facts keep the graph.
    host_facts: crate::batch::virtual_project::EditorSourceFacts,
    mirror: Option<VirtualProject>,
    virtual_ts_options: crate::virtual_ts::VirtualTsOptions,
    configured_global_template_ref: bool,
    imports_alias_template_ref: bool,
    pub(in crate::corsa_bridge) query_surface:
        std::sync::OnceLock<crate::corsa_bridge::vue_document::build::QuerySurface>,
}

impl AliasContext {
    /// What this revision's mirror project retains on the heap, by family.
    pub(in crate::corsa_bridge) fn retained_bytes(
        &self,
    ) -> Option<crate::batch::virtual_project::RetainedBytes> {
        self.mirror.as_ref().map(VirtualProject::retained_bytes)
    }

    #[cfg(test)]
    pub(in crate::corsa_bridge) fn for_host(
        source_path: &Path,
        content: &str,
        overlays: &FxHashMap<PathBuf, &str>,
    ) -> Self {
        build::build(
            source_path,
            content,
            overlays,
            build::SourceRevision {
                requested_sources: &[],
                overlay_identity: 0,
            },
            &mut crate::PackageRouteResolver::default(),
            Default::default(),
            super::super::vue_document::CorsaProjectEnvironment {
                virtual_ts_options: &Default::default(),
                package_routes: &crate::PackageRouteResolver::default(),
                project_root: None,
                tsconfig_path: None,
                editor_session: crate::corsa_bridge::editor_session::fallback_editor_session(),
            },
        )
        .expect("test alias context")
    }

    /// Resolve a Vue route to the materialized companion used by Corsa.
    #[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
    pub(in crate::corsa_bridge) fn resolve_specifier_to_mirror_path(
        &self,
        specifier: &str,
        importer_dir: &Path,
        occurrence_mode: crate::PackageResolutionMode,
    ) -> Option<std::string::String> {
        if let Some(path) =
            resolve_dependency(specifier, importer_dir, &self.project_root, &self.aliases)
        {
            let key = vize_carton::path::canonicalize_non_verbatim(&path);
            if super::inside_node_modules(&key) {
                return None;
            }
            return self.mirror_specifier_for_source(&key);
        }
        // Bare/package-private spellings stay authored. The importer itself is
        // queried inside the Canon mirror, where native TypeScript sees its
        // importer-local node_modules and the byte-identical raw manifest.
        let _ = occurrence_mode;
        None
    }

    #[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
    pub(in crate::corsa_bridge) fn resolve_relative_vue_to_mirror_path(
        &self,
        specifier: &str,
        importer_dir: &Path,
    ) -> Option<std::string::String> {
        if !specifier.starts_with("./") && !specifier.starts_with("../") {
            return None;
        }
        let source = std::fs::canonicalize(importer_dir.join(specifier)).ok()?;
        let source = vize_carton::path::normalize_windows_verbatim_path(source);
        if source
            .extension()
            .is_none_or(|extension| extension != "vue")
        {
            return None;
        }
        self.mirror_specifier_for_source(&source)
    }

    #[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
    fn mirror_specifier_for_source(&self, source: &Path) -> Option<std::string::String> {
        let target = self
            .mirror
            .as_ref()?
            .find_by_original(source)?
            .virtual_path
            .clone();
        let spelled = target.to_string_lossy().replace('\\', "/");
        if super::is_declaration(&target) {
            return Some(
                crate::batch::declaration_module_path(&target)
                    .to_string_lossy()
                    .replace('\\', "/"),
            );
        }
        Some(
            spelled
                .strip_suffix(".tsx")
                .or_else(|| spelled.strip_suffix(".ts"))
                .unwrap_or(&spelled)
                .to_owned(),
        )
    }

    pub(in crate::corsa_bridge) fn mirror_virtual_path(&self, source: &Path) -> Option<PathBuf> {
        self.mirror
            .as_ref()?
            .preferred_materialized_path_for_original(source)
    }

    pub(in crate::corsa_bridge) fn editor_vue_document(
        &self,
        source: &Path,
    ) -> Option<(PathBuf, crate::batch::virtual_project::VueDocumentVirtualTs)> {
        self.mirror.as_ref()?.editor_vue_document(source)
    }

    pub(in crate::corsa_bridge) fn editor_script_document(
        &self,
        source: &Path,
    ) -> Option<(PathBuf, crate::batch::RewriteResult)> {
        self.mirror.as_ref()?.editor_script_document(source)
    }

    pub(in crate::corsa_bridge) fn virtual_ts_options(
        &self,
    ) -> &crate::virtual_ts::VirtualTsOptions {
        &self.virtual_ts_options
    }

    pub(in crate::corsa_bridge) fn configured_global_template_ref(&self) -> bool {
        self.configured_global_template_ref
    }

    pub(in crate::corsa_bridge) fn imports_alias_template_ref(&self) -> bool {
        self.imports_alias_template_ref
    }

    pub(in crate::corsa_bridge) fn mirror_project_root_for_source(
        &self,
        source: &Path,
    ) -> Option<PathBuf> {
        let mirror = self.mirror.as_ref()?;
        mirror.preferred_materialized_path_for_original(source)?;
        Some(mirror.virtual_root().to_path_buf())
    }

    pub(in crate::corsa_bridge) fn reports_diagnostics(&self, source: &Path) -> bool {
        self.mirror
            .as_ref()
            .is_none_or(|mirror| mirror.source_file_policy().accepts_diagnostic_input(source))
    }

    pub(in crate::corsa_bridge) fn mirror_project_config_path(&self) -> Option<PathBuf> {
        Some(self.mirror.as_ref()?.generated_tsconfig_path())
    }

    pub(in crate::corsa_bridge) fn materialized_sources(
        &self,
    ) -> Vec<super::super::vue_document::CorsaMaterializedSource> {
        self.mirror
            .as_ref()
            .map(|mirror| {
                mirror
                    .materialized_source_documents()
                    .into_iter()
                    .map(materialized_source_from_document)
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Documents for the files a graph-fingerprint hit is about to write.
    pub(in crate::corsa_bridge) fn materialized_sources_for_candidates(
        &self,
    ) -> Vec<super::super::vue_document::CorsaMaterializedSource> {
        let Some(mirror) = self.mirror.as_ref() else {
            return Vec::new();
        };
        mirror
            .incremental_candidate_paths()
            .into_iter()
            .filter_map(|path| {
                mirror
                    .materialized_source_document_at(&path)
                    .map(materialized_source_from_document)
            })
            .collect()
    }

    /// The host file's mirror document after a same-graph edit.
    pub(in crate::corsa_bridge) fn materialized_source_for(
        &self,
        source: &Path,
    ) -> Option<super::super::vue_document::CorsaMaterializedSource> {
        self.mirror
            .as_ref()
            .and_then(|mirror| mirror.materialized_source_document(source))
            .map(materialized_source_from_document)
    }

    pub(in crate::corsa_bridge) fn resolve_first_party_source(
        &self,
        specifier: &str,
        importer_dir: &Path,
    ) -> Option<PathBuf> {
        resolve_dependency(specifier, importer_dir, &self.project_root, &self.aliases)
    }

    pub(in crate::corsa_bridge) fn package_route(
        &self,
        specifier: &str,
        importer_dir: &Path,
    ) -> Option<&crate::PackageRoute> {
        let package_key = (
            vize_carton::path::canonicalize_non_verbatim(importer_dir),
            CompactString::from(specifier),
        );
        self.package_routes.get(&package_key)
    }
}

fn materialized_source_from_document(
    document: crate::batch::virtual_project::MaterializedSourceDocument,
) -> super::super::vue_document::CorsaMaterializedSource {
    super::super::vue_document::CorsaMaterializedSource {
        code: super::super::vue_document::MaterializedCode::new(
            &document.materialized_path,
            document.code,
        ),
        materialized_path: document.materialized_path,
        source_path: document.source_path,
        source: document.source,
        mapping: {
            let mut mapping = crate::virtual_ts::ProjectionMapping::from_parts(
                document.mappings,
                document.semantic_links,
            );
            mapping.set_prop_default_key_links(document.prop_default_key_links);
            mapping
        },
        import_source_map: document.import_source_map,
        mapping_kind: match document.mapping_kind {
            crate::batch::virtual_project::MaterializedSourceMappingKind::Generated => {
                super::super::vue_document::CorsaMaterializedMappingKind::Generated
            }
            crate::batch::virtual_project::MaterializedSourceMappingKind::AuthoredIdentity => {
                super::super::vue_document::CorsaMaterializedMappingKind::AuthoredIdentity
            }
            crate::batch::virtual_project::MaterializedSourceMappingKind::Synthetic => {
                super::super::vue_document::CorsaMaterializedMappingKind::Synthetic
            }
        },
    }
}

impl AliasContext {
    pub(in crate::corsa_bridge) fn forget_cached_sources(
        session: &crate::corsa_bridge::EditorMirrorSession,
        source_paths: &[PathBuf],
    ) {
        session.cache().forget_sources(source_paths);
    }
}
