//! Script-level lint rules for Vue.js SFC files. They check TypeScript/JavaScript
//! in `<script>` and `<script setup>` blocks and are **opt-in** via `[rules.script]`.

mod after_await;
#[cfg(feature = "authored-script-rules")]
mod authored;
#[cfg(feature = "authored-script-rules")]
pub use authored::{AuthoredScriptRules, ScriptLintRefusal};
pub(crate) mod component_bindings;
mod component_options;
mod component_options_name_casing;
pub mod composition_api;
mod consistent_type_imports;
mod custom_event_name_casing;
mod define_emits_declaration;
mod define_macros_order;
mod define_props_declaration;
mod define_props_destructuring;
mod exports;
mod jsx_uses_vars;
mod linter;
mod macro_validity;
mod no_arrow_functions_in_watch;
mod no_async_in_computed;
mod no_boolean_default;
mod no_computed_properties_in_data;
mod no_deep_destructure_in_props;
mod no_deprecated_data_object_declaration;
mod no_deprecated_delete_set;
mod no_deprecated_destroyed_lifecycle;
mod no_deprecated_dollar_listeners_api;
mod no_deprecated_dollar_scopedslots_api;
mod no_deprecated_events_api;
mod no_deprecated_model_definition;
mod no_deprecated_props_default_this;
mod no_deprecated_vue_config_keycodes;
pub(crate) mod no_dupe_keys;
mod no_duplicate_attr_inheritance;
mod no_export_in_script_setup;
mod no_expose_after_await;
mod no_get_current_instance;
mod no_import_compiler_macros;
mod no_internal_imports;
mod no_lifecycle_after_await;
mod no_multiple_slot_args;
mod no_next_tick;
mod no_nuxt_config_test_key;
mod no_options_api;
mod no_page_meta_runtime_values;
mod no_potential_component_option_typo;
mod no_reactive_destructure;
mod no_ref_as_operand;
mod no_ref_object_reactivity_loss;
mod no_reserved_identifiers;
mod no_reserved_keys;
mod no_restricted_globals;
mod no_restricted_members;
mod no_setup_props_reactivity_loss;
mod no_side_effects_in_computed;
mod no_template_ref_outside_instance;
mod no_this_in_before_route_enter;
mod no_top_level_ref_in_script;
mod no_unstable_nested_components;
mod no_use_computed_property_like_method;
mod no_watch_after_await;
mod no_with_defaults;
mod nuxt_config_keys_order;
mod one_component_per_file;
mod order_in_components;
mod pinia_prefer_store_to_refs;
mod prefer_computed;
mod prefer_define_options;
mod prefer_import_from_vue;
mod prefer_import_meta;
mod prefer_ref_over_reactive;
mod prefer_use_attrs;
mod prefer_use_id;
mod prefer_use_slots;
mod prefer_use_template_ref;
pub(crate) mod props_emits;
#[doc(hidden)]
pub mod registry;
mod require_define_component;
mod require_explicit_slots;
mod require_expose;
mod require_function_return_type;
mod require_prop_type_constructor;
mod require_render_return;
mod require_slots_as_functions;
mod require_symbol_provide;
mod require_typed_ref;
mod return_in_computed_property;
pub(crate) mod setup_macros;
pub(crate) mod template_scan;
mod valid_define_emits;
mod valid_define_options;
mod valid_define_props;
mod valid_model_definition;
mod valid_next_tick;
pub mod vue_object;
mod vue_router_prefer_named_push;
mod vue_test_utils_no_html_snapshot;

pub use exports::*;
pub use jsx_uses_vars::jsx_referenced_names;
pub use props_emits::collect_options_props;
pub use vize_linter_rule::script_rule::{
    EmitsModuleScript, ModuleScriptContext, NoDupeKeysModuleScript, ScriptLintResult, ScriptRule,
    ScriptRuleMeta, ScriptTemplateRule, SetupDupeKeys, SetupEmitsValidator, SetupPropsDefaults,
    SetupPropsDestructure, SfcScriptContext, TemplateComponentBindings,
};
pub use vize_linter_rule::script_rule::{TemplateSideReads, UnboundRead, script_source_type};

/// Linter for script blocks
pub struct ScriptLinter {
    rules: Vec<Box<dyn ScriptRule>>,
}

#[cfg(test)]
mod tests;

// Couple the opt-in scan's required spelling to the concrete rule that owns
// the metadata. A custom rule can reuse a name without acquiring this capability.
macro_rules! rule_with_authored_spelling {
    ($meta:ident, $spelling:literal) => {
        fn meta(&self) -> &'static vize_linter_rule::script_rule::ScriptRuleMeta {
            &$meta
        }

        #[cfg(feature = "authored-script-rules")]
        fn required_authored_spelling(&self) -> Option<&'static str> {
            Some($spelling)
        }
    };
}
use rule_with_authored_spelling;
