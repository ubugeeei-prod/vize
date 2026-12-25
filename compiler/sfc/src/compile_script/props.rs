//! Props and emit type extraction utilities.
//!
//! This module handles extracting prop types from TypeScript type definitions
//! and processing withDefaults defaults.

mod ast_resolve;
mod callable;
mod defaults;
mod emits;
mod runtime_type;
mod text_resolve;
mod types;
mod validation;
pub(crate) use validation::{validate_model_names, validate_script_analysis_facts};

pub use defaults::extract_with_defaults_defaults;
pub use emits::extract_emit_names_from_type;
pub use runtime_type::{
    add_null_to_runtime_type, is_valid_identifier, resolve_prop_js_type, strip_readonly_prefix,
};
pub use text_resolve::extract_prop_types_from_type;
pub use types::PropTypeInfo;
pub use validation::script_setup_has_semantic_validator_candidates;
pub use validation::{
    validate_script_setup_semantics, validate_script_setup_semantics_located,
    validate_script_setup_semantics_with_parses,
};

pub(crate) use ast_resolve::split_skip_check;
#[cfg(test)]
pub(crate) use defaults::normalize_destructure_default_value;
pub(crate) use defaults::{
    WithDefaultsValues, extract_with_defaults_values,
    normalize_destructure_default_value_with_factory,
};
pub(crate) use runtime_type::{runtime_prop_key, ts_type_to_js_type};
pub(crate) use text_resolve::extract_prop_types_from_type_with_context;
pub(crate) use validation::{
    validate_macro_scope_and_props, validate_macro_scope_for_descriptor,
    validate_macro_scope_references, validate_props_destructure_default_types,
};

#[cfg(test)]
mod tests;
