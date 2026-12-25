//! The Patina integration tests, linked as one binary instead of one per file.

mod additional_directives_options;
mod attribute_hyphenation_ignore;
mod attribute_order_options;
mod jade_profile_lint;
mod no_unused_vars_options;
mod plain_script_rules;
mod public_expression_reports;
mod v_bind_prop_longform;
mod v_for_key_capture;

mod a11y_attribute_spread_labels;
mod a11y_component_for_ids;
mod accessible_content;
mod aria_hidden_static_focus;
mod art_variant_setup_bindings;
mod attr_inheritance_split_scripts;
mod attribute_inheritance_namesake;
mod attribute_inheritance_reference;
mod attribute_order_spreads;
mod bare_reserved_8090;
mod boolean_attr_fix_history;
mod bound_slot_attribute;
mod call_source_7989;
mod component_import_value_reads;
mod component_positive_template_corpus;
mod component_positive_template_reads;
mod component_registration_project_context;
mod component_registration_spans;
mod component_setup_jsx_reads;
mod computed_return_flow_history;
mod computed_side_effects_history;
mod computed_suppression_history;
mod config_history;
mod content_directives_history;
mod css_engine_boundary;
mod css_external_target_history;
mod css_global_compound_ownership;
mod css_global_ownership;
mod css_global_universal_ownership;
mod css_id_selector_ranges;
mod css_style_lane;
mod css_type_aware_ownership;
mod css_utility_literal_tokens;
mod css_value_tokens_7989;
mod current_css_documentation;
mod custom_directive_identity;
mod deep_template_lint;
mod deprecated_attr_border_scope;
mod deprecated_diagnostic_spans;
mod deprecation_report_spans;
mod derived_watchers_7901;
mod enum_template_refs;
mod filter_assertion_history;
mod function_return_type_history;
mod generic_type_reads;
mod global_component_registration;
mod html_content_model_differential;
mod jsx_attribute_syntax;
mod jsx_child_expression_control;
mod legacy_instance_apis;
mod level_vocabulary_compat;
mod lint_history;
mod musea_component_names;
mod musea_variant_registration;
mod native_aria_unsupported_elements;
mod native_canonical_img_alt;
mod native_canonical_tabindex;
mod native_deprecated_attr;
mod native_deprecated_element;
mod native_deprecated_inline_template;
mod native_focus_callbacks;
mod native_header_facts;
mod native_header_rules;
mod native_inline_style;
mod native_ir_accessor_compat;
mod native_lint_tag;
mod native_no_v_html;
mod native_sfc_template_lint;
mod native_syntax_img_alt;
mod native_template_element_callbacks;
mod native_template_lint;
mod native_textarea_mustache;
mod next_tick_history;
mod next_tick_style_resolution;
mod no_bare_strings_target_options;
mod no_dupe_keys_447;
mod no_dupe_keys_eslint_suppression;
mod operational_diagnostic_docs;
mod overwritten_child_content;
mod plain_script_ownership_7934;
mod prop_declaration_parity;
mod props_deep_destructure_8090;
mod props_destructuring;
mod public_vue_imports_8090;
mod pug_template_lint;
mod ref_factory_identity;
mod ref_member_access;
mod referenced_tsconfig_paths_13090;
mod report_history;
mod require_explicit_emits_parity;
mod require_v_for_key_object_bind;
mod require_v_for_key_slot_fallback;
mod reserved_prefix_8090;
mod reserved_suppression_8090;
mod return_prefilter_8090;
mod run_scoped_type_sources;
mod runtime_prop_defaults_8564;
mod scoped_slots_template;
mod script_frame_spans;
mod setup_emits_returns_6097;
mod setup_export_defaults_8090;
mod slot_style_fix_history;
mod static_class_fix;
mod template_component_registration;
mod template_rule_options;
mod template_shadow_scopes;
mod template_shadow_script_exposure;
mod template_style_fix_history;
mod this_in_template_reference;
mod transition_custom_element_children;
mod unified_channel;
mod unused_disable_directives;
mod use_v_on_exact_conflicts;
mod v_for_key_ownership;
mod v_html_on_unknown_lowercase_components;
mod v_on_event_autofix;
mod v_on_hyphenation_suggestions;
mod valid_v_slot_dynamic_bindings;
mod valid_v_slot_dynamic_modifiers;
mod valid_v_slot_parameter_bindings;
mod valid_v_slot_regression;
mod with_defaults_macro_ownership;

use vize_linter::{LintPreset, Linter};

// Exact-packet corpora predate the latest default-preset expansion. The new
// rules have independent membership and behavior coverage, so historical rule
// packets explicitly replay the earlier default boundary.
const LATEST_DEFAULT_RULES: &[&str] = &[
    "script/define-props-destructuring",
    "script/require-define-component",
    "vue/no-undefined-refs",
    "vue/no-unused-setup-bindings",
    "vue/no-this-in-before-route-enter",
];

fn historical_linter(preset: LintPreset) -> Linter {
    historical_linter_with_disabled(preset, &[])
}

fn historical_linter_with_disabled(preset: LintPreset, disabled: &[&str]) -> Linter {
    Linter::with_preset(preset).with_disabled_rules(
        LATEST_DEFAULT_RULES
            .iter()
            .chain(disabled)
            .map(|rule| (*rule).into())
            .collect(),
    )
}
