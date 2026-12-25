//! # vize_typechecker
//!
//! Canon - The standard of correctness for Vize.
//! TypeScript type checker for Vue.js Single File Components.
//!
//! ## Name Origin
//!
//! **Canon** (/ˈkænən/) in art refers to a set of ideal proportions or standards
//! that define perfection. Just as classical sculptors followed canons to
//! achieve harmonious proportions, `vize_typechecker` enforces type correctness
//! as the standard for Vue SFC code.
//!
//! ## Architecture
//!
//! ### Batch Type Checking (via corsa-bind)
//!
//! ```text
//! ┌─────────────────────────────────────────────────────────────────┐
//! │                         vize Process                            │
//! │                                                                 │
//! │  Project                    Virtual Project                     │
//! │  ┌──────────────┐          ┌──────────────────────────┐        │
//! │  │ src/         │          │ cache/vize/canon/project │        │
//! │  │ ├─ App.vue   │ ──────▶  │ ├─ src/                  │        │
//! │  │ ├─ utils.ts  │          │ │  ├─ App.vue.ts         │        │
//! │  │ └─ ...       │          │ │  ├─ utils.ts           │        │
//! │  └──────────────┘          │ │  └─ ...                │        │
//! │                            │ └─ tsconfig.json         │        │
//! │                            └──────────────────────────┘        │
//! │                                       │                         │
//! │                                       ▼                         │
//! │                            ┌──────────────────────────┐        │
//! │                            │  Corsa ProjectSession    │        │
//! │                            │  sync msgpack stdio      │        │
//! │                            └──────────┬───────────────┘        │
//! │                                       │                         │
//! │                                       ▼                         │
//! │                            ┌──────────────────────────┐        │
//! │                            │ Diagnostics + SourceMap  │        │
//! │                            │ → Map to original SFC    │        │
//! │                            └──────────────────────────┘        │
//! └─────────────────────────────────────────────────────────────────┘
//! ```

mod authored_sfc;
pub mod binding_origins;
mod checker;
pub mod component_check_display;
mod context;
#[cfg(feature = "native")]
pub mod corsa_profile;
#[cfg(feature = "native")]
pub mod corsa_session_cache;
mod diagnostic;
#[cfg(feature = "native")]
mod file_uri;
#[cfg(feature = "native")]
pub use file_uri::decode_uri_path;
pub mod intelligence;
mod options_api_setup_spread;
pub mod package_route;
#[cfg(feature = "profiling")]
#[doc(hidden)]
pub mod profiling;
mod script_parse;
pub use script_parse::supports_native_script_syntax;
mod sfc_diagnostics;
pub mod sfc_typecheck;
pub mod template_diagnostic_directives;
pub mod template_instance_names;
mod text_scan;
mod types;
pub mod virtual_ts;

/// Legacy Vue (v0.10 / v0.11 / v1 / v2) type-checking surface. Gated behind the `legacy`
/// feature and dropped from the default Vue 3 build; opt-in only.
#[cfg(feature = "legacy")]
pub mod legacy;

// Batch type checking module (requires native feature)
#[cfg(feature = "native")]
pub mod batch;
#[cfg(feature = "native")]
pub mod corsa_bridge;
/// The one diagnostic assembly post-pass shared by `vize check` and Maestro.
#[cfg(feature = "native")]
pub mod projection;

#[cfg(feature = "native")]
pub mod lsp_client;

#[cfg(feature = "native")]
pub use lsp_client as corsa_client;

#[cfg(all(feature = "native", unix))]
pub mod corsa_server;

#[cfg(feature = "native")]
pub mod typecheck_service;

#[cfg(test)]
#[cfg(feature = "native")]
mod template_ref_registry_scope;

#[cfg(test)]
#[cfg(feature = "native")]
mod tests;

#[cfg(test)]
#[cfg(feature = "native")]
mod type_only_import_anchors;

pub use checker::TypeChecker;
pub use context::{Binding, BindingKind, Import, Prop, TypeContext};
pub use diagnostic::{TypeDiagnostic, TypeErrorCode, TypeSeverity};
pub use sfc_diagnostics::{SfcBlockType, sfc_block_fallback_offset};

// Re-export Locale for i18n support
pub use intelligence::{
    Completion, CompletionKind as IntelCompletionKind, CursorContext, Diagnostic,
    DiagnosticSeverity, HoverInfo, Location, Span, TypeIntelligence,
};
pub use package_route::{
    PackageResolutionContext, PackageResolutionMode, PackageRoute, PackageRouteBinding,
    PackageRouteLookup, PackageRouteMetrics, PackageRouteResolver, PackageRouteSource,
    PackageRouteValidationScope, PackageSourceOptions, is_package_member,
    is_package_self_reference_scope,
};
pub use sfc_typecheck::{
    SfcRelatedLocation, SfcTypeCheckOptions, SfcTypeCheckResult, SfcTypeDiagnostic,
    SfcTypeSeverity, type_check_sfc, type_check_sfc_with_legacy_vue2,
    type_check_sfc_with_options_api,
};
pub use types::{CompletionItem, CompletionKind, TypeInfo, TypeKind};
pub use vize_carton::i18n::Locale;

#[cfg(feature = "native")]
pub use corsa_bridge::{
    CorsaBridge, CorsaBridgeConfig, CorsaBridgeError, CorsaInitialVueDocument,
    CorsaInitialVueProject, CorsaMaterializedMappingKind, CorsaMaterializedSource,
    CorsaScriptVirtualDocument, CorsaScriptVirtualDocumentRequest, CorsaScriptVirtualProject,
    CorsaSourceCatalog, CorsaVueHoverDocument, CorsaVueVirtualDependency, CorsaVueVirtualDocument,
    CorsaVueVirtualDocumentOptions, CorsaVueWorkspaceRequest, DiagnosingConfiguration,
    DiagnosingSnapshot, LspCompletionItem, LspCompletionList, LspCompletionResponse,
    LspDefinitionResponse, LspDiagnostic, LspDocumentation, LspHover, LspHoverContents,
    LspLocation, LspLocationLink, LspMarkedString, LspMarkupContent, LspParameterInformation,
    LspParameterLabel, LspPosition, LspRange, LspSignatureHelp, LspSignatureInformation,
    NativeVueCheck, NativeVueError, OriginalProgramCheck, OriginalProgramError, VIRTUAL_URI_SCHEME,
    is_editor_mirror_path,
};

// Re-export batch type checker
#[cfg(feature = "native")]
pub use batch::{
    BatchTopologyMetrics, BatchTypeChecker, BatchTypeCheckerOptions,
    CONTENT_MAPPER_GENERATED_DIAGNOSTIC_CODE, CONTENT_MAPPER_SFC_PARSE_ERROR_CODE,
    CONTENT_MAPPER_VIRTUAL_EXTENSION, CompilerConfigurationAttempt, CompilerConfigurationSnapshot,
    CompilerOptionsSnapshot, ConfigurationObservations, ContentMapperDiagnostic,
    ContentMapperDiagnosticDirective, ContentMapperDiagnosticDirectives,
    ContentMapperProjectConfiguration, ContentMapperProjectContext, ContentMapperSemanticLink,
    ContentMapperSpan, ContentMapperTransform, ContentMapperTransformOptions,
    ContentMapperTypeSources, ContentMapperUnusedExpectDiagnostic, CorsaError, CorsaExecutor,
    CorsaNotFoundError, DeclarationEmitOptions, DeclarationEmitResult, DeclarationOutput,
    Diagnostic as BatchDiagnostic, ImportRewriter, ImportSourceMap, IncrementalCheckMetrics,
    PackageManager, TsconfigOwnershipCache, TsconfigOwnershipOptions, TsconfigOwnershipSnapshot,
    TsconfigSourceKind, TypeCheckResult as BatchTypeCheckResult,
    TypeChecker as BatchTypeCheckerTrait, UnresolvedExtends, VirtualFile, VirtualProject,
    generate_vue_content_mapper_transform, generate_vue_content_mapper_transform_with_options,
    generate_vue_content_mapper_transform_with_project_context,
    generate_vue_content_mapper_transform_with_project_options,
    generate_vue_content_mapper_transform_with_type_sources, legacy_project_virtual_roots,
    persistent_batch_storage_root, persistent_batch_virtual_root,
    project_declaration_as_typescript, project_virtual_access_path, project_virtual_lock_paths,
    project_virtual_root, snapshot_tsconfig_compiler_options,
    snapshot_tsconfig_vue_compiler_options, snapshot_tsconfig_vue_target,
};

#[cfg(feature = "native")]
pub use typecheck_service::{
    SfcDiagnostic, SfcDiagnosticSeverity, SfcRelatedInfo,
    SfcTypeCheckResult as CorsaTypeCheckResult, TypeCheckService, TypeCheckServiceOptions,
};

#[cfg(all(feature = "native", unix))]
pub use corsa_server::{
    CheckParams, CheckResult as CorsaServerCheckResult, CorsaServer,
    Diagnostic as CorsaServerDiagnostic, JsonRpcError, JsonRpcRequest, JsonRpcResponse,
    ServerConfig,
};

/// Check result from the type checker.
#[derive(Debug, Clone, Default)]
pub struct CheckResult {
    /// Type diagnostics (errors and warnings).
    pub diagnostics: Vec<TypeDiagnostic>,
    /// Error count.
    pub error_count: usize,
    /// Warning count.
    pub warning_count: usize,
}

impl CheckResult {
    /// Create a new empty check result.
    pub fn new() -> Self {
        Self::default()
    }

    /// Check if there are errors.
    pub fn has_errors(&self) -> bool {
        self.error_count > 0
    }

    /// Check if there are any diagnostics.
    pub fn has_diagnostics(&self) -> bool {
        !self.diagnostics.is_empty()
    }

    /// Add a diagnostic.
    pub fn add_diagnostic(&mut self, diagnostic: TypeDiagnostic) {
        match diagnostic.severity {
            TypeSeverity::Error => self.error_count += 1,
            TypeSeverity::Warning => self.warning_count += 1,
        }
        self.diagnostics.push(diagnostic);
    }
}

#[cfg(feature = "authored-script-diagnostics")]
pub use script_parse::observed::{ScriptDiagnosticProfile, ScriptDiagnosticRefusal};

#[cfg(feature = "verified-literal-assignments")]
pub mod literal_assignments;
