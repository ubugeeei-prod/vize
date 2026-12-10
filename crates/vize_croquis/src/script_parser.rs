//! OXC-based script parser for high-performance AST analysis.
//!
//! Uses OXC parser to extract:
//! - Compiler macros (defineProps, defineEmits, etc.)
//! - Top-level bindings (const, let, function, class)
//! - Import statements
//! - Reactivity wrappers (ref, computed, reactive)
//! - Invalid exports in script setup
//! - Nested function scopes (arrow functions, callbacks)
//!
//! ## Module Structure
//!
//! - [`parse`] - Public parse entry points (script setup / plain)
//! - [`result`] - [`ScriptParseResult`] and option/metadata types
//! - [`process`] - Statement and variable processing
//! - [`extract`] - Props/emits extraction and reactivity detection
//! - [`walk`] - Scope walking functions

mod art_target;
mod async_components;
mod binding_initializers;
mod define_art;
mod execution_facts;
mod expose;
mod extract;
mod module_exports;
mod module_reads;
mod occurrences;
mod parse;
mod parse_plain;
mod process;
mod prop_options;
mod recovery;
mod reexecution;
mod result;
mod shared;
mod ssr_calls;
mod ssr_functions;
mod ssr_guards;
mod type_definitions;
mod typeof_refs;
mod unused;
mod value_binding_origins;
mod walk;

#[doc(hidden)]
pub use value_binding_origins::ValueBindingOrigins;
pub(crate) use value_binding_origins::component_binding_reference;

pub use art_target::{ArtTarget, infer_art_target, template_uses_component};
pub use define_art::{parse_define_art, parse_define_art_meta};
pub use module_exports::AuthoredModuleExport;
pub(crate) use module_exports::ModuleExportCapture;
pub(crate) use module_reads::ModuleReadFacts;
#[cfg(test)]
pub(crate) use parse::parse_script_setup_with_exports;
pub(crate) use parse::{
    analyze_repaired_script_setup, analyze_script_setup_program_demand, with_parsed_script_setup,
};
pub use parse::{
    analyze_script_setup_program, parse_script_setup, parse_script_setup_with_generic,
    parse_script_setup_with_generic_and_jsx,
};
#[cfg(test)]
pub(crate) use parse::{parse_script_setup_for_unused, parse_script_setup_for_value_origins};
pub(crate) use parse_plain::{analyze_repaired_script_plain, with_parsed_script_plain};
pub use parse_plain::{
    analyze_script_program, parse_script, parse_script_with_options,
    parse_script_with_options_and_jsx,
};
pub use process::{collect_options_descriptor, collect_options_object, process_statement};
pub(crate) use prop_options::is_const_type_assertion;
pub use prop_options::literal_boolean_type;
pub use recovery::{
    parse_original_for_analysis, parse_program_for_analysis, recover_program_for_analysis,
    with_shared_program_for_analysis,
};
pub(crate) use result::{ReactiveGetterContext, ReactiveValueOrigin, RuntimeObjectLiteral};
pub use result::{ScriptParseResult, ScriptParserOptions};
pub use shared::{ScriptParses, SharedProgram, with_shared_parse};
pub(crate) use typeof_refs::{
    annotation_has_value_reads, arguments_have_value_reads, has_value_type_reads,
    parameters_have_value_reads,
};
pub use unused::setup_generic_reads;
pub(crate) use unused::unused_setup_bindings;

#[cfg(test)]
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
mod tests;

#[cfg(test)]
mod binding_classification_tests;

#[cfg(test)]
mod expose_tests;

#[cfg(test)]
mod emits_ranges_tests;

#[cfg(test)]
mod enum_tests;

#[cfg(test)]
mod interface_extends_tests;

#[cfg(test)]
mod doctor_batch_tests;

#[cfg(test)]
mod async_boundary_tests;

#[cfg(test)]
mod legacy_vue2_tests;

#[cfg(test)]
mod props_destructure_tests;

#[cfg(test)]
mod props_ranges_tests;

#[cfg(test)]
mod runtime_props_tests;

#[cfg(test)]
mod options_api_emits_tests;

#[cfg(test)]
mod setup_context_scope_tests;

#[cfg(test)]
mod with_defaults_tests;

#[cfg(test)]
mod reexecuted_map_tests;

#[cfg(test)]
mod value_binding_origins_tests;

#[cfg(test)]
mod value_binding_origins_callable_tests;

#[cfg(test)]
mod commented_union_props_tests;
