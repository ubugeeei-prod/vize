//! Virtual project management for Corsa-backed type checking.
//!
//! This module materializes a mirrored TypeScript project in
//! a project-keyed namespace in the OS user cache, outside the checked tree,
//! so Corsa can type-check Vue SFCs together with regular TypeScript sources,
//! ambient declarations, and emitted `.d.ts` files.
//!
//! The implementation is split across submodules:
//!
//! - [`project`] — construction, configuration, and file registration.
//! - [`mapping`] — lookup and bidirectional position mapping.
//! - [`materialize`] — writing the virtual tree to disk.
//! - [`tsconfig_gen`] — generating the virtual `tsconfig.json`.
//! - [`build`] / [`passthrough`] — building self-contained registered files.
//! - [`vue_codegen`] / [`diagnostics`] — `.vue` virtual TS and SFC diagnostics.
//! - [`tsconfig_paths`] — tsconfig path resolution and JSONC parsing.

use std::path::PathBuf;

use vize_atelier_core::TemplateSyntaxMode;
use vize_carton::{FxHashMap, FxHashSet, String as CompactString};

use super::import_rewriter::{ImportRewriter, VirtualAliasRewritePolicy};
use super::source_map::CompositeSourceMap;
use super::source_policy::SourceFilePolicy;
use super::{Diagnostic, SfcBlockType};
use crate::virtual_ts::VirtualTsCheckOptions;

mod art_usage;
mod authored_vue_fallbacks;
mod build;
mod content_mapper;
mod content_mapper_config;
pub use content_mapper::{
    CONTENT_MAPPER_GENERATED_DIAGNOSTIC_CODE, CONTENT_MAPPER_SFC_PARSE_ERROR_CODE,
    CONTENT_MAPPER_VIRTUAL_EXTENSION, ContentMapperDiagnostic, ContentMapperDiagnosticDirective,
    ContentMapperDiagnosticDirectives, ContentMapperSemanticLink, ContentMapperSpan,
    ContentMapperTransform, ContentMapperTransformOptions, ContentMapperTypeSources,
    ContentMapperUnusedExpectDiagnostic, generate_vue_content_mapper_transform,
    generate_vue_content_mapper_transform_with_options,
    generate_vue_content_mapper_transform_with_project_context,
    generate_vue_content_mapper_transform_with_project_options,
    generate_vue_content_mapper_transform_with_type_sources,
};
pub use content_mapper_config::{ContentMapperProjectConfiguration, ContentMapperProjectContext};
mod cache_gc;
mod canonical_paths;
mod css_var_usage;
mod declaration_emit;
pub(crate) mod dependency_scan;
mod document;
mod editor_projection;
mod editor_source_facts;
#[cfg(test)]
pub(crate) mod live_projects;
pub(crate) use editor_source_facts::EditorSourceFacts;
mod incremental_graph;
mod module_projection;
mod star_exports;
pub use document::{
    VueDocumentVirtualTs, VueDocumentVirtualTsOptions, generate_vue_document_virtual_ts,
    generate_vue_document_virtual_ts_with_options,
};
// Crate-scoped: the `alias_resolver` parameter names
// `import_rewriter_alias::AliasSpecifierResolver`, which is `pub(crate)`.
pub(crate) use document::generate_vue_document_virtual_ts_with_options_and_alias_resolver;
mod diagnostic_route;
mod diagnostics;
pub(in crate::batch) use diagnostic_route::DiagnosticRoute;
mod esm_declaration_spelling;
mod external_mirror;
pub use external_mirror::external_mirror_original_path;
mod persistent_namespace;
pub(in crate::batch) use persistent_namespace::prepare_persistent_batch_root;
pub use persistent_namespace::{persistent_batch_storage_root, persistent_batch_virtual_root};
mod identity;
pub use identity::{
    legacy_project_virtual_roots, project_virtual_access_path, project_virtual_lock_paths,
    project_virtual_root,
};
mod javascript_sfc;
pub(in crate::batch) use javascript_sfc::javascript_twin_sfc;
mod jsx_build;
mod jsx_codegen;
pub use jsx_codegen::{
    GeneratedJsxFile as JsxDocumentVirtualTs,
    generate_jsx_virtual_ts as generate_jsx_document_virtual_ts,
};
mod foreign_declarations;
mod mapping;
mod retained_bytes;
pub(crate) use mapping::{MaterializedSourceDocument, MaterializedSourceMappingKind};
pub use retained_bytes::RetainedBytes;
mod materialize;
mod materialize_delta;
mod materialize_fingerprint;
#[cfg(test)]
pub(crate) use materialize_delta::take_materialized_hash_count;
mod materialize_links;
mod workspace_aliases;
pub(crate) use materialize_delta::{
    IncrementalMaterialization, MaterializedFileDelta, MaterializedFileSnapshot,
};
mod materialize_stubs;
pub(crate) mod option_probe;
mod package_link_owners;
mod package_node_modules;
pub(crate) mod package_resolution;
mod package_route_discovery;
pub use package_route_discovery::is_vue_runtime_support_specifier;
mod package_route_reachability;
mod package_route_reverse;
pub(crate) use package_route_reachability::package_route_reaches_vue;
pub use package_route_reachability::{
    PACKAGE_REACHABILITY_BUDGET_REVISION, PackageRouteReachability, ReachabilityOutcome,
    ReachabilitySources, ReachabilityWork, scan_package_route_reachability,
};
mod package_placement;
mod package_shadow;
mod package_shadow_groups;
mod package_shadow_owners;
mod package_shadow_rooted;
mod package_shadow_runtime;
mod package_shadow_scope;
mod package_source_index;
mod passthrough;
pub(in crate::batch) use passthrough::rewrite_external_json_import;
mod paths;
pub(in crate::batch) use paths::script_virtual_path;
mod project;
mod project_options;
mod setup_props;
mod topology;
mod typed_router;
pub use topology::BatchTopologyMetrics;
mod included_sources;
mod tsconfig_gen;
pub use tsconfig_gen::{
    CompilerConfigurationAttempt, CompilerConfigurationSnapshot, CompilerOptionsSnapshot,
    ConfigurationObservations, TsconfigOwnershipCache, TsconfigOwnershipOptions,
    TsconfigOwnershipSnapshot, TsconfigSourceKind, TsconfigWildcard, TsconfigWildcardUsage,
    UnresolvedExtends, snapshot_tsconfig_compiler_options, snapshot_tsconfig_vue_compiler_options,
    snapshot_tsconfig_vue_target,
};
mod tsconfig_paths;
// The Corsa session key (P5-8) digests the same `extends` chain.
pub(crate) use tsconfig_paths::{parse_jsonc_value, resolve_extended_tsconfig_path};
mod vue_check_options;
#[cfg(test)]
mod vue_check_options_tests;
mod vue_codegen;
mod vue_compiler_comments;

#[cfg(test)]
mod content_mapper_config_tests;
#[expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#[expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#[cfg(test)]
mod incomplete_expression_tests;
#[expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#[expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#[cfg(test)]
mod tests;

#[expect(
    clippy::disallowed_types,
    reason = "bindings share reachability inputs through Arc"
)]
#[cfg(test)]
mod shadow_prep_scale;
#[cfg(test)]
mod unknown_checks_tests;

#[cfg(test)]
mod dependency_json_modules;

pub(super) const AUTO_IMPORT_STUBS_FILE: &str = "__vize_auto_imports.d.ts";
pub(super) const MODULE_AUGMENTATION_STUBS_FILE: &str = "__vize_module_augmentations.d.ts";
pub(super) const MODULE_AUGMENTATION_STUB_PREFIX: &str = "// @vize-module-augmentation\n";
pub(super) const PACKAGE_BOUNDARY_FILE: &str = "package.json";
pub(super) const VUE_MODULE_STUBS_FILE: &str = "__vize_vue_modules.d.ts";
/// Shared ambient helpers materialized once per program; generated `.vue.ts`
/// modules are emitted with their preamble hoisted into this file.
pub(super) const SHARED_HELPERS_FILE: &str = crate::virtual_ts::SHARED_PREAMBLE_FILE_NAME;
/// Ambient declarations a Canon root may own beside its documents.
pub(crate) const ROOT_DECLARATION_FILES: [&str; 4] = [
    AUTO_IMPORT_STUBS_FILE,
    MODULE_AUGMENTATION_STUBS_FILE,
    VUE_MODULE_STUBS_FILE,
    SHARED_HELPERS_FILE,
];
/// CLI `--incremental` state; survives the materialize prune so the next run
/// can reuse it.
const CLI_BUILD_INFO_DIR: &str = ".vize-buildinfo";

/// Ordered owners for one materialized package shadow path.
///
/// The first route key is the deterministic winner. Keeping that winner at the
/// front avoids scanning every importer whenever another route shares a shadow.
type PackageShadowOwners =
    std::collections::BTreeMap<crate::package_route::PackageRouteKey, PathBuf>;

/// A virtual file in the project.
#[derive(Debug)]
pub struct VirtualFile {
    /// Generated or rewritten source code used by Corsa.
    pub content: CompactString,
    /// Source map for position mapping.
    pub source_map: CompositeSourceMap,
    /// Original file path.
    pub original_path: PathBuf,
    /// Materialized file path inside the virtual project.
    pub virtual_path: PathBuf,
}

/// Original position after mapping.
#[derive(Debug, Clone)]
pub struct OriginalPosition {
    /// Original file path.
    pub path: PathBuf,
    /// Line number (0-based).
    pub line: u32,
    /// Column number (0-based).
    pub column: u32,
    /// SFC block type if applicable.
    pub block_type: Option<SfcBlockType>,
}

/// Answers whether `specifier`, imported by the source at the given path,
/// loads a declaration that augments a module or the global scope. Under
/// `tsc -p` that augmentation reaches every file, so a CLI shard plan keeps
/// the importing source in every shard.
pub type ModuleAugmentationProbe = Box<ModuleAugmentationCheck>;

/// The question a [`ModuleAugmentationProbe`] answers.
pub type ModuleAugmentationCheck = dyn Fn(&std::path::Path, &str) -> bool + Send + Sync;

/// Virtual project for Corsa-backed type checking.
pub struct VirtualProject {
    /// Project root directory.
    project_root: PathBuf,
    /// Links the selected sources cross; they keep their authored path.
    linked_sources: vize_carton::typescript_ownership::LinkedSources,
    /// Package that owns the program when the root widened past it; Canon's
    /// runtime `vue`/`vite` links resolve from here. `None`: the project root.
    runtime_root: Option<PathBuf>,

    /// Project-keyed materialized root. Batch projects use the user cache,
    /// outside the checked tree and `node_modules`; editor projects are
    /// re-scoped to a session-private namespace.
    virtual_root: PathBuf,
    private_batch_namespace: bool,

    /// Shared owner lock held for as long as this project can read or patch
    /// its materialized cache. Cache GC takes the same file exclusively.
    _cache_usage_lock: Option<std::fs::File>,

    /// Explicit tsconfig path, if one was provided by the caller.
    tsconfig_path: Option<PathBuf>,

    /// Immutable compiler authority supplied only by an admitted editor owner.
    #[expect(
        clippy::disallowed_types,
        reason = "immutable snapshots are shared by editor owners"
    )]
    compiler_configuration: Option<std::sync::Arc<CompilerConfigurationSnapshot>>,

    /// Whether the effective tsconfig asks TypeScript to report unused symbols.
    preserve_unused_diagnostics: bool,

    /// The effective Vue config explicitly owns the ambient `useTemplateRef`.
    /// Imported bindings are authenticated from their source syntax instead.
    global_template_ref: tsconfig_gen::vue_compiler_options::GlobalTemplateRef,

    /// Effective TypeScript source membership and JavaScript diagnostic policy.
    source_policy: SourceFilePolicy,

    /// Effective path-alias policy for virtual `.vue` specifier rewrites.
    alias_rewrite_policy: VirtualAliasRewritePolicy,

    /// Global virtual TS options applied to every Vue file.
    virtual_ts_options: project_options::ProjectVirtualTsOptions,
    /// Framework augmentation authority and the configured declaration-root order.
    ambient_order: tsconfig_gen::AmbientOrder,

    /// Authored program files diagnosed in place instead of materialized.
    diagnostic_paths: FxHashSet<PathBuf>,

    /// Canonical sources another program of the same check owns. They enter
    /// this mirror as that program's emitted declarations, never as
    /// projections, so nothing is checked twice.
    foreign_sources: FxHashSet<PathBuf>,
    /// Mirror paths of those declarations; program members like any input.
    foreign_declaration_files: FxHashSet<PathBuf>,

    /// Caller-selected source roots eligible for declaration output. Inferred
    /// package dependencies participate in checking but must not be published
    /// under the virtual external-mirror layout.
    declaration_roots: Option<FxHashSet<PathBuf>>,

    /// Internal check generation settings applied to every Vue file.
    virtual_ts_check_options: VirtualTsCheckOptions,
    typed_router: typed_router::Context,
    /// Importer-local package identities retained until native package
    /// topology is materialized. This must never collapse to a specifier map.
    package_routes: FxHashMap<crate::package_route::PackageRouteKey, crate::PackageRouteBinding>,

    /// Reverse invalidation and importer indexes for persistent refreshes.
    /// These live beside the authoritative bindings so a warm check never has
    /// to clone/sort the whole workspace route set merely to find one package.
    /// The invalidation index is built on the first refresh that asks.
    package_route_reverse: package_route_reverse::PackageRouteReverse,
    package_route_importers: FxHashMap<PathBuf, FxHashSet<crate::package_route::PackageRouteKey>>,
    package_route_source_owners: FxHashMap<PathBuf, usize>,
    /// `package_route_source_owners` keyed by the uncanonicalized route source
    /// paths, so `is_package_route_path` is a lookup instead of a scan of every
    /// route on each registered file.
    package_route_source_paths: FxHashMap<PathBuf, usize>,
    package_route_manifests: FxHashMap<PathBuf, FxHashSet<crate::package_route::PackageRouteKey>>,
    package_route_roots: FxHashMap<PathBuf, FxHashSet<crate::package_route::PackageRouteKey>>,
    package_source_index: FxHashMap<PathBuf, FxHashMap<PathBuf, (PathBuf, PathBuf)>>,

    /// Authored dependency ownership for persistent source membership.
    dependency_edges: FxHashMap<PathBuf, FxHashSet<PathBuf>>,
    dependency_inbound: FxHashMap<PathBuf, usize>,

    /// Shared self-invalidating resolver used when persistent snapshots refresh
    /// a package manifest, link, lockfile, or source without restarting Corsa.
    #[expect(clippy::disallowed_types, reason = "shared across threads")]
    package_route_resolver: std::sync::Arc<std::sync::Mutex<crate::PackageRouteResolver>>,
    package_routes_need_refresh: bool,
    package_route_refresh_keys: FxHashSet<crate::package_route::PackageRouteKey>,

    /// Shadow path -> canonical generated file. Shadows reuse the canonical
    /// source map and never become authored/publishable identities.
    package_shadow_files: FxHashMap<PathBuf, PathBuf>,

    /// Editor-only selector modules. A selector keeps the authored bare
    /// spelling and lets native TypeScript resolve the copied raw manifest.

    /// Raw shadow copies, keyed by materialized path. Package manifests and
    /// relative JSON modules imported by an included package source (#10350).
    package_shadow_manifests: FxHashMap<PathBuf, PathBuf>,
    package_shadow_artifacts: package_shadow_owners::PackageShadowArtifacts,
    retired_package_shadow_paths: FxHashSet<PathBuf>,
    package_shadow_file_owners: FxHashMap<PathBuf, PackageShadowOwners>,
    package_placement: package_placement::PackagePlacement,
    package_shadow_groups: package_shadow_groups::PackageShadowGroups,
    /// Cumulative package listings; importers of one package copy share one.
    #[cfg(test)]
    package_shadow_listings: usize,
    package_shadow_manifest_owners: FxHashMap<PathBuf, PackageShadowOwners>,
    package_shadow_source_paths: FxHashMap<PathBuf, FxHashSet<PathBuf>>,
    package_shadow_dirty_keys: FxHashSet<crate::package_route::PackageRouteKey>,
    package_shadows_initialized: bool,

    /// Package name -> the directories whose `node_modules` host the shadow
    /// scopes shared by every importer that resolved that name to the same
    /// physical package. Names without a single project-wide identity are
    /// absent and keep their per-importer scopes (#4153).
    package_shadow_scopes: FxHashMap<CompactString, Vec<PathBuf>>,

    /// Materialized paths touched by the next persistent patch. Cold
    /// materialization clears this set; warm checks write/hash only these
    /// entries and never walk the virtual tree.
    incremental_materialized_candidates: FxHashSet<PathBuf>,
    incremental_source_nodes_rebuilt: usize,
    /// Cumulative actual registrations, independent of per-materialization counters.
    #[cfg(test)]
    source_registration_count: usize,
    incremental_dependency_nodes_reconciled: usize,
    incremental_shadow_bindings_rebuilt: usize,
    /// Exact package dependency links materialized by the persistent checker.
    /// Each logical link scope owns only the paths below that importer/package
    /// boundary, so a warm route patch never rescans unrelated source roots.
    materialized_package_links: FxHashMap<PathBuf, PathBuf>,
    /// Alias identities committed by the last complete materialization.
    materialized_workspace_alias_plan: workspace_aliases::WorkspaceAliasPlan,
    materialized_package_link_scopes: FxHashMap<PathBuf, FxHashMap<PathBuf, PathBuf>>,
    materialized_package_link_owners: FxHashMap<PathBuf, FxHashMap<PathBuf, PathBuf>>,
    package_link_scope_files: FxHashMap<PathBuf, FxHashMap<PathBuf, usize>>,
    package_link_scope_targets: FxHashMap<PathBuf, FxHashMap<PathBuf, usize>>,
    package_shadow_link_scopes:
        FxHashMap<crate::package_route::PackageRouteKey, Vec<(PathBuf, PathBuf)>>,
    incremental_package_link_scopes: FxHashSet<PathBuf>,
    incremental_link_topology_dirty: bool,
    /// Enable Vue 2.7 / Nuxt 2 Options API compatibility for virtual files.
    options_api: bool,
    /// Editor sessions register reachable in-root scripts too: they have no
    /// generated tsconfig aliasing `.vue` imports into the mirror, so a barrel
    /// like `src/Primitive/index.ts` must be mirrored for its `.vue`
    /// re-exports to rewrite (#3915). Batch keeps the narrow set that
    /// incremental sessions and Tier-L pin (#3898).
    session_scripts: bool,
    /// Editor projections are generated once and reused by disk and overlays.
    editor_document_options: Option<VueDocumentVirtualTsOptions>,
    /// Materialized paths whose pre-rewrite projection text editor module
    /// resolution reads; the text itself is restored from the materialized
    /// code and its import source map instead of being kept twice.
    pre_rewrite_sources: FxHashSet<PathBuf>,
    /// Exact consumers preserved by an authored ambient declaration during the
    /// previous graph. Revisit them when that declaration disappears or changes.
    authored_vue_ambient_bindings: FxHashMap<PathBuf, FxHashSet<CompactString>>,
    legacy_vue2: bool,
    /// Opt-in type-checking of `.jsx`/`.tsx` Vue components (#1497). Default-off:
    /// when disabled, `.jsx`/`.tsx` are passed to TypeScript verbatim (React
    /// passthrough); when enabled, they are routed through the Vize JSX
    /// virtual-TS path.
    jsx_typecheck: bool,

    /// Configured Vue dialect from `vue.version` (default [`VueVersion::V3`]).
    ///
    /// Threaded into virtual-TS generation for dialect-aware Vue instance
    /// typing.
    dialect: vize_carton::config::VueVersion,

    /// Template syntax compatibility used when parsing SFC templates.
    template_syntax: TemplateSyntaxMode,

    /// Enable experimental Vue in-tag comments while parsing SFC templates.
    experimental_in_tag_comments: bool,
    experimental_patterned_template: bool,
    /// Enable experimental strict checking of provided slot child types.
    experimental_strict_slot_children: bool,

    /// Virtual files keyed by materialized path.
    virtual_files: FxHashMap<PathBuf, VirtualFile>,
    shared_helper_source_count: usize,
    /// Exact materialized artifacts owned by each authored source. Persistent
    /// refreshes replace this set atomically so an SFC changing TS/TSX shape
    /// cannot leave an old companion or passthrough file in the program.
    source_artifacts: FxHashMap<PathBuf, SourceArtifacts>,

    /// Non-TS module files that must exist in the virtual mirror for TypeScript
    /// module resolution, keyed by materialized path.
    passthrough_files: FxHashMap<PathBuf, PathBuf>,

    /// Secondary index: original source path -> materialized (virtual) path.
    /// Keeps `find_by_original` / `map_to_virtual` O(1) instead of scanning
    /// every virtual file on each LSP position-mapping request.
    original_index: FxHashMap<PathBuf, PathBuf>,

    /// Original source text when it differs from materialized code, keyed by
    /// materialized path. Identity scripts use `VirtualFile::content` directly;
    /// the first later rewrite moves that buffer here without copying. This is
    /// the exact text source-map offsets refer to (including unsaved buffers),
    /// so mapping never re-reads potentially newer disk state.
    original_contents: FxHashMap<PathBuf, CompactString>,

    /// Materialized paths of `.vue` files whose script block is JavaScript.
    /// TypeScript diagnostics mapped back into these files are dropped unless
    /// the project enables `checkJs` (see [`javascript_sfc`], #3322).
    unchecked_javascript_files: FxHashSet<PathBuf>,
    /// Templates that leave `checkUnknownProps` off; any one of them declares
    /// vue-tsc's props fallback for the whole program (#11628).
    props_fallback_files: FxHashSet<PathBuf>,

    /// Whether a source's bare import loads a declaration that augments a
    /// module (see [`ModuleAugmentationProbe`]).
    module_augmentation_probe: Option<ModuleAugmentationProbe>,

    /// Parser diagnostics collected before Corsa runs.
    diagnostics: Vec<Diagnostic>,

    /// Import rewriter for `.vue` specifiers inside TypeScript sources.
    rewriter: ImportRewriter,

    #[cfg(test)]
    _live: live_projects::LiveProject,
}

#[derive(Default)]
struct SourceArtifacts {
    /// The registration-time `realpath` of the source.
    canonical_original: PathBuf,
    diagnostic_route: DiagnosticRoute,
    virtual_paths: Vec<PathBuf>,
    passthrough_paths: Vec<PathBuf>,
    empty_module_exports: bool,
    module_exports: Option<Box<[vize_semantic::script_parser::AuthoredModuleExport]>>,
    star_projection: Option<star_exports::StarProjection>,
    authored_vue_ts_specifiers: FxHashSet<CompactString>,
    dependency_syntax_facts: Option<build::DependencySyntaxFacts>,
    /// The registration's import-rewrite parse, kept only until the import
    /// graph is final (see [`build::RegisteredFile::rewrite_syntax`]).
    rewrite_syntax: Option<crate::batch::import_rewriter::ModuleRewriteSyntax>,
}

#[cfg(test)]
mod preparation_import_facts_test_snapshot;

mod ambient_declarations;
pub(crate) use ambient_declarations::imports_vue_module;
