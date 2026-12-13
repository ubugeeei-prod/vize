//! Scope closure generation for virtual TypeScript.
//!
//! Generates TypeScript closures that mirror Vue's template scope hierarchy,
//! including v-for, v-slot, and event handler scopes. Uses recursive
//! tree-based generation so nested scopes are properly contained.

mod children;
mod closures;
mod component_event_navigation;
mod component_events;
mod component_navigation;
mod component_prop_checker;
mod component_prop_expressions;
mod component_prop_navigation;
pub(crate) use component_navigation::push_ts_single_quoted_literal;
pub(crate) use component_prop_navigation::slot_navigation_source_range;
mod component_props;
mod component_ref_props;
mod component_slots;
mod context;
mod css_bind_checks;
mod dynamic_component;
mod emit;
mod empty_component_props;
mod entry;
mod event_handler;
mod event_scope;
mod expect_owner_splices;
mod explicit_generics;
mod expression_scanner;
mod forwarded_roots;
mod globals;
mod handler_shape;
mod inline_callback_classifier;
mod listener_values;
mod native_prop_names;
mod node;
mod patterns;
mod ref_instances;
mod root_callback_owners;
mod root_owner_packets;
pub(crate) use root_owner_packets::RootOwnerBuffer;
mod slot_outlet_props;
pub(crate) use slot_outlet_props::has_inferred_slots;
#[cfg(test)]
mod condition_and_listener_reads_tests;
#[cfg(test)]
mod projection_size;
mod slot_scope;
mod vif_guard;
mod vif_guard_chain;

pub(crate) use component_events::{emit_event_inference_helpers, emit_gate_aliases};
pub(crate) use component_prop_checker::{
    contains_inline_function_prop_value, is_inline_callback_prop,
};
pub(crate) use component_ref_props::is_inline_ref_callback_prop;
pub(crate) use context::{
    ComponentBindingCheck, GlobalComponentCheck, ScopeGenerationOptions, ScopeMappings,
};
pub(crate) use dynamic_component::is_owned_dynamic_component_alias;
pub(crate) use dynamic_component::is_owned_named_dynamic_component;
pub(crate) use entry::generate_scope_closures;
pub(crate) use forwarded_roots::{FORWARDED_RETURN_KEY, FORWARDED_ROOT_HELPERS, SLOTS_RETURN_KEY};
pub(crate) use globals::{
    authored_instance_declares_unknown_names, is_declared_template_context_name,
    is_strict_template_context_candidate, is_template_instance_global_name,
    script_top_level_binding_names,
};
pub(crate) use inline_callback_classifier::is_direct_inline_function_prop_value;
pub(crate) use ref_instances::{REF_INSTANCE_HELPERS, REFS_RETURN_KEY, instantiated_ref_starts};
pub(crate) use slot_scope::emit_slot_payload_helpers;
pub(crate) use vif_guard::append_ignored_vif_guard_open;
pub(crate) use vif_guard::remove_enclosing_vif_guard_prefix;
pub(crate) use vif_guard_chain::{
    append_chained_vif_condition_open, append_chained_vif_guard_close,
    append_chained_vif_guard_open, open_chained_vif_guard_block,
};

/// Indentation is presentation-only, but carrying the full lexical depth on
/// every emitted line makes a deeply nested template quadratic in bytes.
/// Preserve the first 32 two-space indentation steps exactly, then cap
/// pathological nesting at 64 bytes per emitted line.
const MAX_GENERATED_INDENT_BYTES: usize = 64;

fn nested_indent(indent: &str) -> vize_carton::String {
    if indent.len() >= MAX_GENERATED_INDENT_BYTES {
        return vize_carton::String::from(
            indent.get(..MAX_GENERATED_INDENT_BYTES).unwrap_or(indent),
        );
    }
    vize_carton::cstr!("{indent}  ")
}

#[cfg(test)]
mod indentation_tests {
    use super::{MAX_GENERATED_INDENT_BYTES, nested_indent};

    #[test]
    fn nested_indentation_preserves_32_steps_then_stays_bounded() {
        let mut indent = vize_carton::String::new("");
        for depth in 1..=4_096 {
            indent = nested_indent(&indent);
            assert_eq!(indent.len(), (depth * 2).min(MAX_GENERATED_INDENT_BYTES));
        }
    }
}
