//! Expression and component prop check generation for virtual TypeScript.
//!
//! Handles generating TypeScript code for template expressions (with optional
//! v-if narrowing) and component prop value type assertions.

mod binding_mapping;
mod bound_props;
mod callback_prop_resolution;
#[cfg(test)]
mod callback_prop_resolution_tests;
mod comment_spans;
mod component_prop_bindings;
mod component_props;
#[cfg(test)]
mod component_props_tests;
mod component_ref_callbacks;
#[cfg(test)]
mod component_slot_contract_tests;
pub(crate) mod constructor_instance;
mod directive_values;
#[cfg(test)]
mod directive_values_tests;
mod dynamic_arguments;
mod generic_props_call;
mod implied_guard;
mod incomplete;
mod keyed_slot;
mod native_slot_names;
pub(crate) use keyed_slot::generate_keyed_slot_binding;
pub(crate) use native_slot_names::append_native_slot_name_checks;
mod model_modifiers;
pub(super) mod model_update;
mod native_props;
pub(crate) use native_props::{binds_dom_property, dom_property_key, push_dom_element_lookup};
#[cfg(test)]
mod native_props_tests;
#[cfg(test)]
mod prop_name_casing_tests;
mod prop_sources;
mod props_literal;
pub use props_literal::NAMED_PROP_DIAGNOSTIC_MARKER;
#[cfg(feature = "native")]
pub use props_literal::key_sub_spans;
pub(crate) use props_literal::{
    append_inference_props_literal, append_props_literal, append_spread_value, flush_binding_reads,
    prop_entry_sub_spans_with_synthetic_value_gaps, reset_binding_reads,
};
pub(crate) use props_literal::{
    append_mapped_computed_prop_entry, dynamic_bind_value_range, is_dynamic_model_binding,
    is_dynamic_name_binding, model_value_range, name_source_range,
};
mod instance_rewrite;
pub(crate) use instance_rewrite::{
    PreparedInstanceRewrite, computed_payload_needs_repair, prepare_instance_rewrite,
};
mod read_ownership;
mod readonly_event;
pub(crate) use readonly_event::rewrite_readonly_event;
mod reserved_props;
pub(crate) use spread_reserved_props::BindingRewrite;
#[cfg(test)]
mod sequence_prop_tests;
mod slot_condition_reads;
pub(crate) use slot_condition_reads::SlotConditionReads;
mod spread_reserved_props;
mod statement_guard;
mod statements;
mod ts_suppression_comments;
pub(super) mod unchecked_prop_values;
mod value_checks;
mod vapor_directive;
mod vif_chain;

#[cfg(test)]
mod tests;

pub(crate) use component_props::{
    ComponentPropCheckContext, ComponentPropSource, generate_component_prop_checks,
};
pub(crate) use generic_props_call::{
    generate_slot_constructor_capture, generate_slot_host_binding,
};
pub(crate) use incomplete::{
    align_retained_values, ends_unfinished, isolate_incomplete_expression,
    isolate_incomplete_handler,
};
pub(crate) use model_modifiers::ModelModifierBindings;
pub(crate) use prop_sources::{
    PropSpan, append_prop_value, ends_in_line_comment, generated_prop_span, generated_prop_value,
    prop_name_source_range, prop_value_source_range,
};
pub(crate) use reserved_props::{
    map_rewritten_template_binding, rewrite_reserved_template_binding,
};
pub(crate) use statement_guard::guarded_callback_reads;
pub(crate) use statements::{
    ExpressionListEmitContext, generate_expressions, generate_expressions_in_enclosing_guard,
    generate_isolated_interpolations, should_isolate_interpolations,
};
pub(crate) use ts_suppression_comments::{
    CallbackParameterRewrite, callback_parameters_on_ignored_line,
    callback_parameters_on_ignored_line_with_ranges,
};
pub(crate) use value_checks::{TemplateValueCheckTables, TemplateValueChecks};
pub(crate) use vif_chain::is_v_if_chain_boundary;
