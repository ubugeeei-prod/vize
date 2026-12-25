//! # vize_typechecker_generator
//!
//! The TypeScript documents Vize checks a Vue component through: the virtual
//! module of a single-file component, the maps back to the authored text, and
//! the checks that need nothing but that text.
//!
//! No part of this crate starts a TypeScript session or reads a project.
//! `vize_typechecker` does both, and re-exports what it needs from here.

#[doc(hidden)]
pub mod authored_sfc;
pub mod binding_origins;
pub mod component_check_display;
#[doc(hidden)]
pub mod import_source_map;
#[cfg(feature = "verified-literal-assignments")]
pub mod literal_assignments;
#[doc(hidden)]
pub mod options_api_setup_spread;
#[doc(hidden)]
pub mod project_files;
#[doc(hidden)]
pub mod script_parse;
mod sfc_diagnostics;
pub mod sfc_typecheck;
#[doc(hidden)]
pub mod source_map;
pub mod template_diagnostic_directives;
pub mod template_instance_names;
#[doc(hidden)]
pub mod text_scan;
pub mod virtual_ts;

#[cfg(test)]
#[cfg(feature = "native")]
mod template_ref_registry_scope;

#[cfg(test)]
#[cfg(feature = "native")]
mod type_only_import_anchors;

pub use import_source_map::{ImportSourceMap, OffsetAdjustment, RewriteResult};
#[cfg(feature = "authored-script-diagnostics")]
pub use script_parse::observed::{ScriptDiagnosticProfile, ScriptDiagnosticRefusal};
pub use script_parse::supports_native_script_syntax;
pub use sfc_diagnostics::{SfcBlockType, sfc_block_fallback_offset};
pub use sfc_typecheck::{
    SfcRelatedLocation, SfcTypeCheckOptions, SfcTypeCheckResult, SfcTypeDiagnostic,
    SfcTypeSeverity, type_check_sfc, type_check_sfc_with_legacy_vue2,
    type_check_sfc_with_options_api,
};
pub use source_map::{CompositeSourceMap, SfcBlockRange, SfcSourceMap};
