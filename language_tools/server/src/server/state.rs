//! Server state management.
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "lsp_types fields store std String; shared state lives in std Arc"
)]

mod art_template_context;
#[cfg(feature = "native")]
mod canonical_paths;
mod client_capabilities;
mod config;
mod default;
mod features;
mod lint_hover;
#[cfg(feature = "experimental-source-navigation")]
mod module_links;
#[cfg(feature = "retained-program")]
mod native_names;
mod plugin_lint;
#[cfg(test)]
mod plugin_lint_tests;
#[cfg(feature = "native")]
mod project_contexts;
mod resident;
mod virtual_docs;
mod workspace_folders;

#[cfg(feature = "native")]
mod batch_cache;
mod binding_occurrences;
#[cfg(feature = "native")]
mod corsa;
#[cfg(feature = "native")]
mod corsa_overlays;
#[cfg(feature = "native")]
mod corsa_requests;
#[cfg(feature = "native")]
mod diagnostic_locks;
#[cfg(feature = "native")]
mod global_components;
#[cfg(feature = "native")]
mod global_tag_names;
#[cfg(feature = "native")]
mod native_hover;
#[cfg(feature = "native")]
mod native_navigation_answers;
#[cfg(feature = "native")]
mod nuxt_template_globals;
#[cfg(feature = "native")]
pub(crate) mod workspace_preparation;
#[cfg(feature = "native")]
mod workspace_project_files;
#[cfg(feature = "native")]
mod workspace_vue_files;

#[cfg(test)]
mod config_tests;
#[cfg(all(test, feature = "native"))]
mod corsa_overlays_perf_tests;
#[cfg(all(test, feature = "native"))]
mod corsa_overlays_tests;
#[cfg(test)]
mod tests;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use dashmap::DashMap;
use parking_lot::{Mutex, RwLock};
use tower_lsp::lsp_types::{Diagnostic, Url};
use vize_shared_lib::config::{GlobalTypesConfig, LinterConfig, TypeCheckerConfig};
use vize_shared_lib::dialect::VueDialect;

#[cfg(feature = "native")]
use futures::lock::Mutex as AsyncMutex;
#[cfg(feature = "native")]
use std::sync::OnceLock;
#[cfg(feature = "native")]
use vize_typechecker::BatchTypeChecker;
#[cfg(feature = "native")]
use vize_typechecker_session::CorsaBridge;

use crate::document::DocumentStore;
use crate::virtual_code::VirtualCodeGenerator;
use config::host::ProjectModel;

#[cfg(feature = "native")]
pub(crate) use config::host::ExitStorageLease;
#[cfg(feature = "native")]
pub(crate) use corsa_requests::{CorsaRequestScope, CorsaRequestStamp};
pub use features::LspFeatureConfig;
#[cfg(feature = "experimental-source-navigation")]
pub(crate) use module_links::physical::{ModuleTargetGateError, ModuleTargetStamp};
#[cfg(feature = "experimental-source-navigation")]
pub(crate) use module_links::{
    ModuleLinkContext, ModuleLinkContextError, ModuleLinkRetirement, ModuleLinkTerminationLease,
};
#[cfg(feature = "retained-program")]
pub(crate) use native_names::{
    NativeLinkedNamesRoute, NativeLinkedNamesTicket, NativeNamesConfigurationError,
    NativeNamesParserTicket, NativeNamesSettings,
};
#[cfg(feature = "native")]
pub(crate) use project_contexts::current::InitialConfigurationContinuation;

#[cfg(feature = "native")]
pub use batch_cache::BatchTypeCheckCache;
#[cfg(feature = "native")]
pub(crate) use nuxt_template_globals::NuxtTemplateNames;

/// Server state containing all runtime data.
pub struct ServerState {
    /// Document store for managing open documents
    pub documents: DocumentStore,
    #[cfg(feature = "native")]
    project_contexts: project_contexts::ProjectContexts,
    #[cfg(feature = "retained-program")]
    native_linked_editing: AtomicBool,
    #[cfg(feature = "retained-program")]
    native_names: RwLock<native_names::Generations>,
    #[cfg(feature = "experimental-source-navigation")]
    module_links: RwLock<module_links::Session>,
    /// Memoized SFC descriptors, one parse per buffer revision (P5-6a).
    pub(crate) resident: resident::ResidentCache,
    /// Virtual code generator (reusable)
    virtual_gen: RwLock<VirtualCodeGenerator>,
    /// Cached virtual documents per file.
    ///
    /// Stored behind an `Arc` so [`Self::get_virtual_docs`] can hand out an
    /// owned snapshot instead of a `DashMap` shard guard: readers on the LSP's
    /// single executor thread stay alive across `.await` points, and a live
    /// shard guard there deadlocks the whole server against the next
    /// `didOpen`/`didChange` write (#3377, same class as #3315/#3373).
    virtual_docs_cache: DashMap<Url, virtual_docs::CachedVirtualDocuments>,
    binding_occurrences: DashMap<Url, Arc<binding_occurrences::CachedOccurrences>>,
    /// Query-independent symbols for exact open revisions and watched disk
    /// generations. Searches filter this text-free index instead of reparsing
    /// scripts, styles, emits and slots for every typed query.
    pub(crate) workspace_symbol_cache:
        Arc<DashMap<Url, Arc<crate::ide::workspace_symbols::CachedDocumentSymbols>>>,
    /// Published lint diagnostics for the current document revision. Hover
    /// reads this instead of running the linter on every pointer movement.
    lint_hover_cache: DashMap<Url, (i32, Arc<Vec<Diagnostic>>)>,
    pub(super) open_imports: super::importers::OpenImportIndex,
    /// Importer-scoped package routes reused by synchronous IDE requests.
    /// The resolver validates manifest, link, and source inputs before each
    /// cache hit, so session reuse cannot return a stale export target.
    pub(crate) package_route_resolver: Mutex<vize_typechecker::PackageRouteResolver>,
    /// Package routes of imported components (diagnostics, hover, completion,
    /// slot and event definition). Apart from the resolver the import index
    /// and Corsa share, so a diagnostics pass neither waits on their lookups
    /// nor moves their validation epoch.
    pub(crate) component_route_resolver: Mutex<vize_typechecker::PackageRouteResolver>,
    /// Physical path identities used by canonical editor mapping. File events
    /// invalidate the table before the next request.
    #[cfg(feature = "native")]
    canonical_paths: DashMap<PathBuf, PathBuf>,
    /// Parsed metadata for imported components, keyed by resolved path.
    /// Lets template completion skip re-reading + re-parsing + re-analyzing an
    /// imported component on every keystroke; entries are invalidated by the
    /// component file's length + modification time.
    component_metadata_cache:
        DashMap<PathBuf, crate::ide::completion::template::CachedComponentMetadata>,
    /// Closed `.vue` files announced through workspace file-operation events.
    /// These stay separate from [`Self::documents`]: document features must
    /// only serve editor-open buffers, while workspace symbol search also
    /// needs to follow files created and deleted on disk mid-session.
    #[cfg(feature = "native")]
    workspace_vue_files: DashMap<Url, ()>,
    #[cfg(feature = "native")]
    workspace_project_files: workspace_project_files::Inventory,
    /// Enabled LSP feature surface.
    lsp_features: RwLock<LspFeatureConfig>,
    /// Fast path for checking whether type-aware features are enabled.
    lsp_typecheck_enabled: AtomicBool,
    /// Test-only proof that project-independent handlers never enter Corsa routing.
    #[cfg(all(test, feature = "native"))]
    canonical_bridge_requests: std::sync::atomic::AtomicUsize,
    /// Soft diagnostic progress threshold; native work continues after it.
    native_diagnostic_timeout_ms: std::sync::atomic::AtomicU64,
    /// Client can request documentation through the native completion resolver.
    completion_documentation_resolve: AtomicBool,
    /// Native lint edits may carry the version explicitly advertised by this client.
    #[cfg(feature = "native")]
    versioned_lint_edits: AtomicBool,
    /// Type checker options and project identity shared by LSP diagnostics.
    /// Corsa options, timeout, and the effective tsconfig belong to one snapshot.
    type_checker_config: RwLock<(TypeCheckerConfig, u64, ProjectModel)>,
    /// User-declared template globals shared by every virtual TypeScript path.
    global_types: RwLock<GlobalTypesConfig>,
    /// Vue 3 Options API binding-resolution opt-in from config.
    type_checker_options_api: RwLock<bool>,
    /// Vue 2.7 / Nuxt 2 type checker compatibility flag from config.
    type_checker_legacy_vue2: RwLock<bool>,
    type_checker_vue_version: RwLock<vize_shared_lib::config::VueVersion>,
    /// Type-aware LSP features for `.jsx`/`.tsx` Vue components (#1498).
    /// Fresh projects enable these; dedicated config retains its opt-in default.
    /// Mixed React projects can disable them with `typeChecker.jsxTypecheck`.
    type_checker_jsx_typecheck: RwLock<bool>,
    experimental_patterned_template: AtomicBool,
    /// Linter options shared by LSP diagnostics.
    linter_config: RwLock<(LinterConfig, vize_shared_lib::config::LinterFeatureFlags)>,
    /// Typed per-rule lint options (`linter.ruleOptions`) for configurable
    /// script rules; loaded alongside `linter_config` (#1891).
    linter_rule_options: RwLock<vize_shared_lib::config::ConfigLintRuleOptions>,
    /// Explicit Vue dialect from config (`dialect` key). `None` means the
    /// dialect is detected structurally per document.
    dialect_config: RwLock<Option<VueDialect>>,
    /// Per-workspace-folder linter contexts for true multi-root sessions
    /// (#3240). Empty for clients that only send `rootUri`.
    workspace_folder_configs: RwLock<Vec<workspace_folders::WorkspaceFolderConfig>>,
    /// Formatting options loaded from the shared Vite project configuration.
    #[cfg(feature = "glyph")]
    format_options: RwLock<config::FormatterSnapshot>,
    /// Corsa bridge for native TypeScript language features. Lazily
    /// initialized; cleared again by [`Self::retire_corsa_bridge`] when the
    /// backend process dies mid-session so the next request can respawn it
    /// (#3240).
    #[cfg(feature = "native")]
    corsa_bridge: RwLock<Option<Arc<CorsaBridge>>>,
    /// Serializes Corsa bridge initialization without tying us to a runtime.
    #[cfg(feature = "native")]
    corsa_init_lock: AsyncMutex<()>,
    /// Hold one complete native open/query/map operation, never syntax-only RPCs.
    #[cfg(feature = "native")]
    corsa_request_lock: AsyncMutex<()>,
    /// Last exact typed-hover answer. Pointer motion commonly asks for the same
    /// token repeatedly, so retain one bounded revision-stamped response.
    #[cfg(feature = "native")]
    native_hover: native_hover::NativeHoverCache,
    /// Last exact answers for repeated navigation requests. Each request kind
    /// retains one bounded revision-stamped response.
    #[cfg(feature = "native")]
    native_navigation_answers: native_navigation_answers::NativeNavigationAnswers,
    /// Lets a workspace-wide request build its projection outside that lock.
    #[cfg(feature = "native")]
    pub(crate) workspace_preparation: workspace_preparation::WorkspacePreparation,
    /// Source-independent project/config/backend changes fence pending replies.
    #[cfg(feature = "native")]
    corsa_environment_revision: std::sync::atomic::AtomicU64,
    #[cfg(feature = "native")]
    corsa_environment_changes: std::sync::atomic::AtomicUsize,
    /// Dynamic workspace file watching was registered successfully, so the
    /// editor mirror can trust captured disk inputs between notifications.
    #[cfg(feature = "native")]
    corsa_disk_watcher_registered: AtomicBool,
    /// No client watcher: the editor mirror sweeps its disk inputs in the
    /// background instead of validating them on every request.
    #[cfg(feature = "native")]
    corsa_disk_sweep: AtomicBool,
    /// Per-document diagnostic passes. Watcher refreshes and consecutive
    /// didChange notifications may be polled concurrently by tower-lsp, but
    /// they must not race the same Corsa virtual document.
    #[cfg(feature = "native")]
    diagnostic_locks: DashMap<Url, Arc<diagnostic_locks::DiagnosticDocument>>,
    /// Flag to track if Corsa initialization has been attempted and failed
    #[cfg(feature = "native")]
    corsa_init_failed: std::sync::atomic::AtomicBool,
    /// Human-readable reason recorded on Corsa init failure, used by
    /// `corsa_init_failure()` to surface diagnostic context to handlers and
    /// tests. Populated alongside `corsa_init_failed` (see #751).
    #[cfg(feature = "native")]
    corsa_init_failure_reason: RwLock<Option<Arc<str>>>,
    /// True once the LSP server has shown the user a one-shot
    /// `window/showMessage` explaining that type checking is unavailable.
    /// Prevents the message from firing once per file.
    #[cfg(feature = "native")]
    typecheck_unavailable_notified: std::sync::atomic::AtomicBool,
    /// Workspace root path
    #[cfg(feature = "native")]
    workspace_root: RwLock<Option<PathBuf>>,
    /// Cached project declarations that augment Vue's global components.
    #[cfg(feature = "native")]
    global_component_references: global_components::GlobalComponentReferences,
    /// Names each Nuxt project auto-imports into its templates, shared with
    /// every project context so one watched event refreshes them all.
    #[cfg(feature = "native")]
    nuxt_template_globals: Arc<nuxt_template_globals::NuxtTemplateGlobals>,
    /// Batch type checker (lazy initialized, sync)
    #[cfg(feature = "native")]
    batch_checker: OnceLock<Arc<RwLock<BatchTypeChecker>>>,
    /// Batch type check result cache
    #[cfg(feature = "native")]
    batch_cache: BatchTypeCheckCache,
    /// Unsaved-buffer overlays handed to Corsa, rebuilt incrementally.
    ///
    /// Rebuilding the whole set per pass costs one full copy of every open
    /// document per keystroke; this keeps the unchanged ones and re-reads only
    /// the document whose revision moved (#3442).
    #[cfg(feature = "native")]
    corsa_overlays: corsa_overlays::CorsaOverlayCache,
}

impl ServerState {
    /// Close a document and release any cached Corsa overlay immediately.
    #[cfg(test)]
    pub(crate) fn close_document(&self, uri: &Url) {
        self.documents.close(uri);
        self.forget_closed_document(uri);
    }

    pub(crate) fn forget_closed_document(&self, uri: &Url) {
        self.lint_hover_cache.remove(uri);
        self.workspace_symbol_cache.remove(uri);
        self.resident.close_document(uri);
        #[cfg(feature = "native")]
        {
            self.native_hover.remove(uri);
            self.native_navigation_answers.remove(uri);
            self.corsa_overlays.remove(uri);
            self.remove_idle_diagnostic_lock(uri);
        }
    }

    /// Rename a document while dropping the overlay cached under its old URI.
    pub(crate) fn rename_document(&self, old_uri: &Url, new_uri: Url) -> bool {
        let renamed = self.resident.rename(&self.documents, old_uri, new_uri);
        if renamed {
            self.workspace_symbol_cache.remove(old_uri);
        }
        #[cfg(feature = "native")]
        if renamed {
            self.native_hover.remove(old_uri);
            self.native_navigation_answers.remove(old_uri);
            self.corsa_overlays.remove(old_uri);
            self.remove_idle_diagnostic_lock(old_uri);
        }
        renamed
    }

    /// Check whether LSP type checking is enabled.
    #[inline]
    pub fn is_lsp_typecheck_enabled(&self) -> bool {
        self.lsp_typecheck_enabled.load(Ordering::SeqCst)
    }

    /// Effective Vue dialect for a document, decided once per document version.
    ///
    /// Non-HTML documents (SFCs, scripts) always use the standard Vue dialect.
    /// For standalone HTML documents an explicit `dialect` config key wins;
    /// otherwise the structural petite-vue detection memoized on the open
    /// document is used. `content` is only consulted as a fallback when the
    /// document is not in the store.
    pub fn document_dialect(&self, uri: &Url, content: &str) -> VueDialect {
        if !crate::utils::is_standalone_html_path(uri.path()) {
            return VueDialect::Vue;
        }
        if let Some(configured) = *self.dialect_config.read() {
            return configured;
        }
        match self.documents.get(uri) {
            Some(document) if document.petite_vue_detected() => VueDialect::PetiteVue,
            Some(_) => VueDialect::Vue,
            None => vize_shared_lib::dialect::standalone_html_dialect(None, content),
        }
    }

    /// Check whether LSP lint diagnostics are enabled.
    #[inline]
    pub fn is_lsp_lint_enabled(&self) -> bool {
        self.lsp_features().lint
    }
}

#[cfg(feature = "experimental-declaration-products")]
pub use global_tag_names::{DeclarationToolProducts, DeclarationToolRefusal};
