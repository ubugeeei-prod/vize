//! Vue Vapor mode compiler.
//!
//! Vapor mode is a new compilation strategy that generates more efficient code
//! by eliminating the virtual DOM overhead for static parts of the template.
//!
//! ## Stability
//!
//! **Experimental.** Public APIs and generated output may change in any release. See the
//! [Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

pub mod compile;
pub mod generate;
pub mod generators;
mod if_protocol;
pub use if_protocol::with_indexed_if;
pub mod ir;
#[doc(hidden)]
pub mod l3;
pub mod lower;
mod nesting;
pub mod steps;

#[cfg(test)]
#[expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    reason = "test fixtures and insta snapshots use std strings and format"
)]
mod tests;
#[cfg(test)]
mod tests_authored_string_literals;
#[cfg(test)]
mod tests_block_shapes;
#[cfg(test)]
mod tests_component_assets;
#[cfg(test)]
mod tests_component_prop_modifiers;
#[cfg(test)]
mod tests_davinci_differential;
#[cfg(test)]
mod tests_dotted_slots;
#[cfg(test)]
mod tests_dynamic_component;
#[cfg(test)]
mod tests_expression_errors;
#[cfg(test)]
mod tests_fragment_text;
#[cfg(test)]
mod tests_generated_identity;
#[cfg(test)]
mod tests_implicit_default_slot;
#[cfg(test)]
mod tests_insertion_state;
#[cfg(test)]
mod tests_invalid_nesting;
#[cfg(test)]
mod tests_once_components;
#[cfg(test)]
mod tests_root_component;
#[cfg(test)]
mod tests_runtime_set_attrs;
#[cfg(test)]
mod tests_same_event_listeners;
#[cfg(test)]
mod tests_set_html;
#[cfg(test)]
mod tests_setup_components;
#[cfg(test)]
mod tests_sibling_navigation;
#[cfg(test)]
mod tests_slot_destructure;
#[cfg(test)]
mod tests_slot_outlets;
#[cfg(test)]
mod tests_source_map;
#[cfg(test)]
mod tests_static_attribute_entities;
#[cfg(test)]
mod tests_static_style;
#[cfg(test)]
mod tests_svg;
#[cfg(test)]
mod tests_template_children;
#[cfg(test)]
mod tests_template_refs;
#[cfg(test)]
mod tests_v_pre_tags;
#[cfg(test)]
mod tests_valueless_attr;
#[cfg(test)]
mod tests_vnode_hooks;

pub use compile::{
    VaporCompileResult, VaporCompilerExperimentalOptions, VaporCompilerOptions, compile_vapor,
    compile_vapor_with_custom_elements_and_template_syntax,
    compile_vapor_with_custom_elements_template_syntax_and_diagnostics,
    compile_vapor_with_custom_elements_template_syntax_and_experimental_options,
    compile_vapor_with_custom_elements_template_syntax_diagnostics_and_experimental_options,
    compile_vapor_with_diagnostics, compile_vapor_with_experimental_options,
    compile_vapor_with_sfc_context, compile_vapor_with_sfc_context_and_capture,
    compile_vapor_with_sfc_context_and_codegen_options, compile_vapor_with_template_syntax,
    compile_vapor_with_template_syntax_and_diagnostics,
    compile_vapor_with_template_syntax_and_experimental_options,
};
#[expect(deprecated, reason = "re-exported until their removal")]
pub use compile::{
    compile_vapor_with_vue_parser_quirks, compile_vapor_with_vue_parser_quirks_and_diagnostics,
};
pub use generate::{
    VaporGenerateExperimentalOptions, VaporGenerateOptions, VaporGenerateResult, generate_vapor,
    generate_vapor_from_transformed_root, generate_vapor_with_options,
    generate_vapor_with_options_and_experimentals,
};
pub use generators::{
    GenerateContext, build_text_expression, can_inline_text, can_optimize_for, can_use_ternary,
    capitalize_event_name, escape_template, generate_async_component, generate_attribute,
    generate_block, generate_class_binding, generate_component_prop, generate_create_component,
    generate_create_text_node, generate_delegate_event, generate_directive,
    generate_directive_array, generate_dynamic_component, generate_effect_wrapper,
    generate_event_options, generate_for, generate_for_memo, generate_if, generate_if_expression,
    generate_inline_handler, generate_keep_alive, generate_resolve_component,
    generate_resolve_directive, generate_set_dynamic_props, generate_set_event, generate_set_prop,
    generate_set_text, generate_style_binding, generate_suspense, generate_template_declaration,
    generate_template_instantiation, generate_text_content, generate_to_display_string,
    generate_v_cloak_removal, generate_v_show, generate_with_directives, is_v_pre_element,
    normalize_prop_key,
};
pub use ir::{
    BlockIRNode, ComponentKind, CreateComponentIRNode, DirectiveIRNode, DynamicFlag,
    EventModifiers, EventOptions, ForIRNode, GetTextChildIRNode, IRDynamicInfo, IREffect,
    IRNodeType, IRProp, IRSlot, IfIRNode, InsertNodeIRNode, NegativeBranch, OperationNode,
    PrependNodeIRNode, RootIRNode, SetDynamicPropsIRNode, SetEventIRNode, SetHtmlIRNode,
    SetPropIRNode, SetTemplateRefIRNode, SetTextIRNode, SlotOutletIRNode,
};
pub use lower::transform_to_ir;
pub use steps::{
    collect_component_slots, generate_element_template, generate_event_handler,
    generate_model_handler, generate_text_expression, generate_v_show_effect, get_model_arg,
    get_model_event, get_model_modifiers, get_model_value, get_show_condition, get_tag_name,
    has_dynamic_bindings, has_event_listeners, has_lazy_modifier, has_number_modifier,
    has_trim_modifier, is_component, is_dynamic_binding, is_slot_outlet, is_static_element,
    is_template_wrapper, needs_transition, parse_for_alias, should_merge_text_nodes,
    transform_for_node, transform_if_branches, transform_interpolation, transform_slot_outlet,
    transform_text, transform_v_bind, transform_v_bind_dynamic, transform_v_for, transform_v_if,
    transform_v_model, transform_v_on, transform_v_show,
};
