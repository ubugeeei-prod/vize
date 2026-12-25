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

mod checker;
mod context;
#[cfg(feature = "native")]
pub use vize_corsa::profile as corsa_profile;
mod diagnostic;
pub mod intelligence;
pub use vize_typechecker_config::package_route;
#[cfg(feature = "profiling")]
#[doc(hidden)]
pub mod profiling;
mod types;
#[cfg(feature = "native")]
use vize_corsa::file_uri;
#[cfg(feature = "native")]
use vize_typechecker_client::lsp_client as corsa_client;

#[cfg(feature = "native")]
use vize_typechecker_generator::authored_sfc;
#[cfg(feature = "verified-literal-assignments")]
pub use vize_typechecker_generator::literal_assignments;
use vize_typechecker_generator::text_scan;
pub use vize_typechecker_generator::{
    binding_origins, component_check_display, sfc_typecheck, supports_native_script_syntax,
    template_diagnostic_directives, template_instance_names, virtual_ts,
};
#[cfg(feature = "observed-style-modules")]
pub use vize_typechecker_projector::css_modules::ObservedStyleModules;

/// Legacy Vue (v0.10 / v0.11 / v1 / v2) type-checking surface. Gated behind the `legacy`
/// feature and dropped from the default Vue 3 build; opt-in only.
#[cfg(feature = "legacy")]
pub mod legacy;

// Batch type checking module (requires native feature)
#[cfg(feature = "native")]
pub mod batch;
/// The one diagnostic assembly post-pass shared by `vize check` and Maestro.
#[cfg(feature = "native")]
pub mod projection;

#[cfg(test)]
#[cfg(feature = "native")]
mod tests;

pub use checker::TypeChecker;
pub use context::{Binding, BindingKind, Import, Prop, TypeContext};
pub use diagnostic::{TypeDiagnostic, TypeErrorCode, TypeSeverity};
pub use vize_typechecker_generator::{SfcBlockType, sfc_block_fallback_offset};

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

// Re-export batch type checker
#[cfg(feature = "native")]
pub use batch::{
    BatchTopologyMetrics, BatchTypeChecker, BatchTypeCheckerOptions, CompilerConfigurationAttempt,
    CompilerConfigurationSnapshot, CompilerOptionsSnapshot, ConfigurationObservations, CorsaError,
    CorsaExecutor, CorsaNotFoundError, DeclarationEmitOptions, DeclarationEmitResult,
    DeclarationOutput, Diagnostic as BatchDiagnostic, ImportRewriter, ImportSourceMap,
    IncrementalCheckMetrics, PackageManager, TsconfigOwnershipCache, TsconfigOwnershipOptions,
    TsconfigOwnershipSnapshot, TsconfigSourceKind, TypeCheckResult as BatchTypeCheckResult,
    TypeChecker as BatchTypeCheckerTrait, UnresolvedExtends, VirtualFile, VirtualProject,
    legacy_project_virtual_roots, persistent_batch_storage_root, persistent_batch_virtual_root,
    project_declaration_as_typescript, project_virtual_access_path, project_virtual_lock_paths,
    project_virtual_root, snapshot_tsconfig_compiler_options,
    snapshot_tsconfig_vue_compiler_options, snapshot_tsconfig_vue_target,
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
pub use vize_typechecker_generator::{ScriptDiagnosticProfile, ScriptDiagnosticRefusal};
