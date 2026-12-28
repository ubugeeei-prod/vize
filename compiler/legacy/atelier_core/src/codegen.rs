//! VDOM code generation.
//!
//! This module generates JavaScript render function code from the transformed AST.

mod authored_calls;
mod children;
mod component_binding;
mod context;
pub mod document;
mod element;
pub(crate) use element::helpers::is_dynamic_component;
mod emit;
mod entry;
mod expression;
mod generate;
mod helpers;
mod node;
mod patch_flag;
mod props;
pub mod rewrite_spans;
mod root;
mod slots;
pub mod source_map;
pub mod source_map_anchor;
mod v_for;
mod v_if;

#[cfg(test)]
#[expect(clippy::disallowed_macros, reason = "insta and fixtures use format!")]
mod tests;

#[cfg(test)]
#[expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    reason = "insta and fixtures use format!; fixtures use std strings"
)]
mod span_tests;

#[cfg(test)]
mod component_name_literal_tests;

#[cfg(test)]
use crate::options::CodegenOptions;

pub use authored_calls::{
    AuthoredElementCalls, CallEnvelopeError, generate_with_authored_element_calls,
};
pub use context::{CodegenContext, CodegenResult, CodegenResultWithSections, CodegenSections};
pub use expression::convert_line_comments_to_block;
// `pub` (P2-9 series 6): the Davinci differential comparator drives the
// shipped constant classifier from test space to detect where the L2
// lane's deliberately weaker const rule diverges (`consts_templates`),
// so the oracle is this function itself rather than a drift-prone copy.
pub use helpers::is_constant_simple_expression;
pub use helpers::is_runtime_helper_alias;
// Shared with the dialect-gated Vue 2 filter transform, which builds the same
// `_filter_<name>` asset id the codegen preamble declares.
pub use entry::{
    generate, generate_with_experimental_options, generate_with_merge_props,
    generate_with_sections, generate_with_sections_and_experimental_options,
    generate_with_sections_and_experimental_options_and_slot_scope,
    generate_with_sections_and_experimental_options_slot_scope_and_environment,
    generate_with_vnode_factory, generate_with_vnode_factory_and_child_values,
    generate_with_vnode_factory_and_merge_props,
};
#[cfg(feature = "legacy")]
pub use helpers::filter_identifier;
pub(crate) use helpers::{escape_js_string, is_builtin_component, is_valid_js_identifier};
