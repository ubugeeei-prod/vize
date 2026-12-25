//! Batch TypeScript type checking for Vue SFC.
//!
//! This module provides batch type checking via `corsa-bind`.
//! It transforms Vue SFC files into pure TypeScript, materializes a virtual
//! project in a project-keyed namespace under the user cache, and
//! requests diagnostics from
//! Corsa's LSP instead of parsing CLI text output.

mod cache_lock;
use vize_corsa::error;
mod executor;
mod import_rewriter;
mod internal_type_names;
pub use import_rewriter::{ModuleSpecifierFactsCache, declaration_module_path};
pub mod import_rewriter_alias;
#[cfg(test)]
mod import_rewriter_authored_vue_ts_tests;
#[cfg(test)]
mod import_rewriter_dts_tests;
#[cfg(test)]
mod import_rewriter_tests;
#[cfg(test)]
mod import_rewriter_type_tests;
#[cfg(test)]
mod import_rewriter_virtual_tests;
mod materialize_fs;
mod materialize_lock;
mod runtime_deps;
#[cfg(any(test, feature = "test-support"))]
pub use runtime_deps::{VUE_RUNTIME_DOM_STUB_TYPES, write_vue_facade};
pub(crate) use vize_typechecker_config::SourceFilePolicy;
use vize_typechecker_generator::source_map;
mod type_checker;
pub mod virtual_project;
pub(crate) mod virtual_specifier_message;

pub use error::{CorsaError, CorsaNotFoundError, CorsaResult, PackageManager};
pub use executor::CorsaExecutor;
pub use import_rewriter::{ImportRewriter, ImportSourceMap, OffsetAdjustment, RewriteResult};
pub use internal_type_names::present_internal_type_names;
pub use source_map::{CompositeSourceMap, SfcBlockRange, SfcSourceMap};
pub use type_checker::{
    BatchTypeChecker, BatchTypeCheckerOptions, DeclarationEmitOptions, DeclarationEmitResult,
    DeclarationOutput, IncrementalCheckMetrics, TypeCheckResult, TypeChecker,
};
pub use virtual_project::{
    BatchTopologyMetrics, CompilerConfigurationAttempt, CompilerConfigurationSnapshot,
    CompilerOptionsSnapshot, ConfigurationObservations, JsxDocumentVirtualTs,
    ModuleAugmentationProbe, OriginalPosition, PACKAGE_REACHABILITY_BUDGET_REVISION,
    PackageRouteReachability, ReachabilityOutcome, ReachabilitySources, ReachabilityWork,
    TsconfigOwnershipCache, TsconfigOwnershipOptions, TsconfigOwnershipSnapshot,
    TsconfigSourceKind, TsconfigWildcard, TsconfigWildcardUsage, UnresolvedExtends, VirtualFile,
    VirtualProject, VueDocumentVirtualTs, VueDocumentVirtualTsOptions,
    external_mirror_original_path, generate_jsx_document_virtual_ts,
    generate_vue_document_virtual_ts, generate_vue_document_virtual_ts_with_options,
    is_vue_runtime_support_specifier, legacy_project_virtual_roots, persistent_batch_storage_root,
    persistent_batch_virtual_root, project_virtual_access_path, project_virtual_lock_paths,
    project_virtual_root, scan_package_route_reachability, snapshot_tsconfig_compiler_options,
    snapshot_tsconfig_vue_compiler_options, snapshot_tsconfig_vue_target,
};
pub use virtual_specifier_message::{AUTHORED_VUE_TS_SENTINEL, restore_virtual_vue_specifiers};
pub use vize_typechecker_projector::declaration_path::project_declaration_as_typescript;
pub use vize_typechecker_projector::vue_template_ref_global::declares_vue_template_ref_global;
pub use vize_typechecker_projector::vue_template_ref_module::reexports_vue_template_ref;

pub(crate) use virtual_specifier_message::AUTHORED_VUE_TS_ALIAS_SENTINEL;

pub use vize_typechecker_generator::{SfcBlockType, sfc_block_fallback_offset};
use vize_typechecker_projector::component_literal_key;
pub use vize_typechecker_projector::diagnostics::Diagnostic;

#[cfg(feature = "authored-declarations")]
pub use vize_typechecker_projector::declaration_products;
