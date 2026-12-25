//! Diagnostics aggregation from multiple sources.
//!
//! Aggregates diagnostics from:
//! - SFC parser errors
//! - Template parser errors
//! - vize_linter (linter)
//! - Future: vize_typechecker (type checker)
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "tower-lsp lsp_types take std String/HashMap values, built with to_string/format!"
)]

#[cfg(all(test, feature = "native"))]
mod art_dependency_typecheck_tests;
mod art_lint;
#[cfg(test)]
mod art_lint_tests;
#[cfg(all(test, feature = "native"))]
mod art_variant_hover_after_diagnostics_tests;
#[cfg(all(test, feature = "native"))]
mod art_variant_typecheck_tests;
#[cfg(all(test, feature = "native"))]
mod assembly_parity_custody;
#[cfg(all(test, feature = "native"))]
mod assembly_parity_tests;
mod builder;
mod cached_descriptor;
mod collectors;
mod component_props;
#[cfg(test)]
mod component_props_tests;
#[cfg(test)]
mod configured_global_components_tests;
#[cfg(test)]
mod configured_lint_tests;
#[cfg(feature = "native")]
pub(in crate::ide) mod corsa;
#[cfg(test)]
mod default_lint_correctness_tests;
#[cfg(test)]
mod default_migration_tests;
#[cfg(all(test, feature = "native"))]
mod editor_event_partial_diagnostics_tests;
#[cfg(all(test, feature = "native"))]
mod editor_jsx_tests;
#[cfg(all(test, feature = "native"))]
mod editor_pinned_case_fixture;
#[cfg(all(test, feature = "native"))]
mod editor_reference_options_tests;
#[cfg(all(test, feature = "native"))]
mod editor_source_action_tests;
#[cfg(all(test, feature = "native"))]
mod editor_template_value_syntax_tests;
#[cfg(all(test, feature = "native"))]
mod editor_typecheck_defaults_tests;
#[cfg(all(test, feature = "native"))]
mod editor_typecheck_emit_tests;
#[cfg(all(test, feature = "native"))]
mod editor_typecheck_fixture;
#[cfg(all(test, feature = "native"))]
mod editor_typecheck_tests;
#[cfg(all(test, feature = "native"))]
mod editor_typecheck_unknown_options_tests;
#[cfg(all(test, feature = "native"))]
mod editor_typecheck_vue_helper_tests;
#[cfg(all(test, feature = "native"))]
mod editor_unparsed_art_script_tests;
#[cfg(all(test, feature = "native"))]
mod editor_unparsed_script_tests;
mod line_index;
mod linter_options;
#[cfg(feature = "native")]
mod native;
pub(in crate::ide) mod patina;
#[cfg(all(test, feature = "native"))]
mod project_global_components_tests;
mod service;
mod severity;
#[expect(
    clippy::disallowed_macros,
    reason = "insta snapshot macros expand through std::format!; see CONTRIBUTING.md, \"Snapshot assertions in test targets\""
)]
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tsrx_lint_tests;
#[cfg(all(test, feature = "native"))]
mod typecheck_unavailable_tests;
mod vize_sfc_type;
#[cfg(all(test, feature = "native"))]
mod vize_sfc_type_tests;

pub use builder::DiagnosticBuilder;
#[cfg(feature = "native")]
pub(crate) use corsa::initial::PreparedInitialApiDiagnostics;
#[cfg(feature = "native")]
pub(crate) use native::timeout::{typecheck_pending_hint, with_native_diagnostic_progress};
#[cfg(feature = "native")]
pub(crate) use native::{CombinedDiagnostics, NativeDiagnostic, NativeFamily};

pub use service::DiagnosticService;
pub use severity::Severity;

pub(in crate::ide) use line_index::LineIndex;
#[cfg(test)]
pub(in crate::ide) use line_index::offset_to_line_col;
#[cfg(feature = "native")]
pub(in crate::ide) use service::VirtualTsResult;

#[cfg(feature = "native")]
pub(crate) const TYPECHECK_UNAVAILABLE_HINT_MESSAGE: &str = "Type checking is unavailable in this workspace. Make sure `tsconfig.json` exists. \
     Provide a native TypeScript compiler, for example `typescript-native@npm:typescript@7.1.0-beta`, \
     or configure `typeChecker.corsaPath`, `CORSA_PATH`, or `TSGO_PATH`; \
     see https://vizejs.dev/guide/static-analysis.";

#[cfg(feature = "native")]
pub(crate) const TYPECHECK_UNAVAILABLE_NOTICE_MESSAGE: &str = "Vize: type checking is unavailable in this workspace. Make sure tsconfig.json exists. \
     Provide a native TypeScript compiler, for example `typescript-native@npm:typescript@7.1.0-beta`, \
     or configure `typeChecker.corsaPath`, `CORSA_PATH`, or `TSGO_PATH`.";

/// Diagnostic source identifiers.
pub mod sources {
    pub const SFC_PARSER: &str = "vize/sfc";
    pub const SFC_COMPILER: &str = "vize/sfc-compile";
    pub const TEMPLATE_PARSER: &str = "vize/template";
    pub const SCRIPT_PARSER: &str = "vize/script";
    pub const JSX_COMPILER: &str = "vize/jsx";
    pub const LINTER: &str = "vize/lint";
    pub const TYPE_CHECKER: &str = "vize/types";
    pub const COMPONENTS: &str = "vize/components";
    pub const MUSEA: &str = "vize/musea";
}

#[cfg(feature = "experimental-component-props")]
pub use component_props::original::ComponentPropDiagnosticIssue;

#[cfg(feature = "experimental-ambient-project")]
pub use corsa::ambient_project::{AmbientComponentProject, AmbientProjectError};
