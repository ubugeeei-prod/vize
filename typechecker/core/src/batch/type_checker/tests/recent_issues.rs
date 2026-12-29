use super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};
mod allow_importing_ts_extensions;
mod annotated_slot_body_fallback;
mod art_variant;
mod art_variant_implicit_component;
mod authored_listener_types;
mod authored_prop_types;
mod authored_vue_ambient;
mod auto_imported_type_reexports;
mod beyond_vue_tsc;
mod commented_merged_class_style;
mod component_display_names;
mod component_dynamic_model_values;
mod component_dynamic_prop_comments;
mod component_dynamic_prop_entities;
mod component_dynamic_prop_whitespace;
mod component_event_assignment_scope;
mod component_function_ref_contract;
mod component_function_ref_instance;
mod component_listener_alias_scope;
mod component_listener_guard_share;
mod component_listener_prop_duplicate;
mod component_options_index_signature;
mod component_prop_regressions;
mod component_render_h_props;
mod component_spread_duplicate_diagnostics;
mod component_vif_guard_ts7006;
mod constructor_native_props_origin;
#[cfg(unix)]
mod constructor_vue_proof;
#[cfg(unix)]
mod constructor_vue_return_consumer;
mod content_mapper_duplicate_attributes;
mod content_mapper_musea_art;
mod content_mapper_nuxt_emit;
mod css_module_classes;
mod css_side_effect_import;
mod define_model_template_unwrap;
mod diagnostic_normalization;
mod directive_anchors;
mod directive_values;
mod dom_property_bindings;
mod dynamic_component_index_targets;
mod dynamic_component_keys;
mod dynamic_component_scoped_aliases;
mod dynamic_component_union_listener;
mod emit_camel_kebab_twins;
mod emit_props_listener_block_scope;
mod emits_binding_name;
mod empty_required_props;
mod event_handler_terminal_line_comment;
mod exact_optional_props;
mod external_esm_module_augmentation;
mod external_slot_payloads;
mod fallthrough_builtin_roots;
mod fallthrough_global_roots;
mod fallthrough_known_attributes;
mod generic_component_cast;
mod generic_component_contextual_function_props;
mod generic_component_defaulted_function_props;
mod generic_component_mount_slots;
mod generic_component_parity;
mod generic_constructor_bound_copy;
mod generic_constructor_callback_props;
mod generic_constructor_missing_props;
mod generic_constructor_model_payload;
mod generic_constructor_slots;
mod generic_fallthrough_key_witness;
mod generic_inherit_attrs_open_tail;
mod generic_local_indexing;
mod generic_slot_names;
mod generic_slot_props;
mod global_augmentation_stub_precedence;
mod global_component_callbacks;
mod guarded_arrow_listener;
mod guarded_listener_nested_callback;
mod import_meta;
mod imported_component_ref_expose;
mod imported_props_name;
mod imported_runtime_props;
mod instance_input_keys;
mod intrinsic_jsx_attributes;
mod javascript_sfc_membership;
mod json_alias_parent_boundaries;
mod jsx_map_template_refs;
mod large_declaration_identity;
mod legacy_js_mixin_receiver;
mod lexical_dollar_slots;
mod lib_type_shadowing_audit;
mod lib_type_shadowing_props;
mod lib_type_shadowing_setup_helpers;
mod lib_type_shadowing_template_helpers;
mod library_generic_kebab_emits;
mod library_generic_props_fallback;
mod listener_attribute_parity;
mod listener_contract;
mod literal_dynamic_slot_names;
mod long_prop_kebab_case;
mod native_inline_event_handler;
mod native_prop_anchors;
mod nested_dynamic_component_loops;
mod nested_vif_comment_ranges;
mod normalization;
mod nuxt_island_props;
mod nuxt_plugin_injections;
mod open_slot_index_signature;
mod optional_boolean_props;
mod options_api_bridge_anchors;
mod options_api_data_assignment;
mod options_api_declaration_instance;
mod options_api_global_augmentation;
mod options_api_import_shadow;
mod options_api_inherited_members;
mod options_api_inherited_template_members;
mod options_api_repeated_instance_reads;
mod options_api_shared_helpers;
mod package_local_vue_identity;
mod pascal_case_prop_names;
mod plain_options_global_augmentation;
mod public_base_pattern_keys;
mod public_instance_contract;
mod readonly_union_flow;
mod real_project_parity;
mod real_vue;
mod recovered_jsx_syntax;
mod reference_path_dot_directory;
mod reference_path_module;
mod release_opaque_slot_hosts;
mod required_default_props;
mod runtime_prop_null_type_array;
mod scoped_slot_listener_narrowing;
mod script_consumed_slots;
mod script_vapor_setup;
mod sequence_prop_expressions;
mod setup_custom_properties;
mod setup_type_exports;
mod setup_verbatim_lines;
mod sfc_syntax_error_module;
mod shared_helper_shadowing;
mod single_required_camel_prop;
mod slot_condition_outlet_read;
mod slot_key;
mod slot_outlet_computed_comment_recovery;
mod slot_outlet_computed_keywords;
mod slot_outlet_computed_payloads;
mod slot_outlet_computed_receivers;
mod slot_outlet_computed_suppression;
mod slot_outlet_loose_payload;
mod slots_display_name;
mod split_script_diagnostic_anchors;
mod spread_props;
mod spread_scope_bindings;
mod static_listener_emit_gate;
mod strict_attrs_merge_props;
mod strict_route_instance_global;
mod strict_template_context_names;
mod style_v_bind_checks;
mod template_handler_block_globals;
mod template_handler_ts7006;
mod template_instance_props;
mod template_key_expressions;
mod template_ref_parse_recovery;
mod template_ref_slot_vnode_handlers;
mod ts_extension_substitution;
mod tsx_catch_all_emits;
mod undeclared_component_listener;
mod undeclared_instance_globals;
mod undeclared_listener_index_signature;
mod union_props_model_precedence;
mod unknown_checks;
mod unmapped_template_fallback;
mod v_for_source_callbacks;
mod v_slot_parameter_default;
mod vapor_anchors;
mod vapor_component_type;
mod vfor_const_listener_narrowing;
mod vue27_render_h;

pub(super) use normalization::normalize_component_check_props_tail;

#[test]
fn issue_2645_infers_generic_sfc_props_in_tsx() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "issue-2645-generic-sfc-tsx",
        &[
            (
                "src/Child.vue",
                r#"<script setup lang="ts" generic="T = string">
defineProps<{ value: T }>();
</script>
"#,
            ),
            (
                "src/usage.tsx",
                r#"import Child from "./Child.vue";
export default () => <Child value={123} />;
"#,
            ),
        ],
    );
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "preserve",
    "jsxImportSource": "vue",
    "noEmit": true
  },
  "include": ["src/**/*"]
}"#,
    )
    .unwrap();

    let Some(snapshot) = snapshot_project_diagnostics(&project_root) else {
        let _ = std::fs::remove_dir_all(&project_root);
        return;
    };

    assert!(
        snapshot.iter().all(|(file, code, message)| {
            !(file == "src/usage.tsx" && *code == Some(2322) && message.contains("never"))
        }),
        "generic SFC props should infer from TSX usage, got: {snapshot:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn issue_2646_does_not_widen_generic_template_refs() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "issue-2646-generic-template-ref",
        &[(
            "src/Foo.vue",
            r#"<script setup lang="ts" generic="T">
import { ref } from "vue";

const value = ref<T>();

function update(value: T | undefined) {}
</script>

<template>
  <button @click="update(value)" />
</template>
"#,
        )],
    );

    let Some(snapshot) = snapshot_project_diagnostics(&project_root) else {
        let _ = std::fs::remove_dir_all(&project_root);
        return;
    };

    assert!(
        snapshot.iter().all(|(file, code, message)| {
            !(file == "src/Foo.vue" && *code == Some(2345) && message.contains("$WidenTemplateRef"))
        }),
        "generic refs should keep T | undefined in templates, got: {snapshot:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn issue_2647_keeps_setup_type_imports_and_local_aliases_separate() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "issue-2647-setup-type-import-scope",
        &[
            (
                "src/types.ts",
                "export type MaybeElement = Element | null;\n",
            ),
            (
                "src/Foo.vue",
                r#"<script lang="ts">
export type FooContext = MaybeElement;
</script>

<script setup lang="ts">
import type { MaybeElement } from "./types";

type MaybeElement = HTMLElement | null;
</script>
"#,
            ),
        ],
    );

    let Some(snapshot) = snapshot_project_diagnostics(&project_root) else {
        let _ = std::fs::remove_dir_all(&project_root);
        return;
    };

    assert!(
        snapshot.iter().all(|(file, code, message)| {
            !(file == "src/Foo.vue" && *code == Some(2440) && message.contains("MaybeElement"))
        }),
        "setup type imports and local aliases should not collide, got: {snapshot:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn issue_2648_exposes_props_inherited_from_imported_interfaces() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "issue-2648-imported-interface-props",
        &[
            (
                "src/Base.vue",
                r#"<script lang="ts">
export interface BaseProps {
  decorative?: boolean;
}
</script>
"#,
            ),
            (
                "src/Foo.vue",
                r#"<script setup lang="ts">
import type { BaseProps as ImportedProps } from "./Base.vue";

interface Props extends ImportedProps {}
defineProps<Props>();
</script>

<template>
  {{ decorative }}
</template>
"#,
            ),
        ],
    );

    let Some(snapshot) = snapshot_project_diagnostics(&project_root) else {
        let _ = std::fs::remove_dir_all(&project_root);
        return;
    };

    assert!(
        snapshot.iter().all(|(file, code, message)| {
            !(file == "src/Foo.vue" && *code == Some(2304) && message.contains("decorative"))
        }),
        "imported interface props should be template bindings, got: {snapshot:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn issue_2649_keeps_v_slot_scope_spread_object_compatible() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "issue-2649-v-slot-spread",
        &[
            (
                "src/Base.vue",
                r#"<template>
  <slot value="one" />
</template>
"#,
            ),
            (
                "src/Foo.vue",
                r#"<script setup lang="ts">
import Base from "./Base.vue";
</script>

<template>
  <Base v-slot="slotData">
    <slot v-bind="{ ...slotData }" />
  </Base>
</template>
"#,
            ),
        ],
    );

    let Some(snapshot) = snapshot_project_diagnostics(&project_root) else {
        let _ = std::fs::remove_dir_all(&project_root);
        return;
    };

    assert!(
        snapshot.iter().all(|(file, code, message)| {
            !(file == "src/Foo.vue" && *code == Some(2698) && message.contains("Spread types"))
        }),
        "v-slot scope should be spread-compatible, got: {snapshot:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn issue_2650_preserves_exposed_component_instance_casts() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "issue-2650-exposed-instance-cast",
        &[
            (
                "src/Base.vue",
                r#"<script setup lang="ts">
function syncModelValue() {}
defineExpose({ syncModelValue });
</script>
"#,
            ),
            (
                "src/Foo.vue",
                r#"<script setup lang="ts">
import { ref, watchEffect } from "vue";
import type { ComponentPublicInstance } from "vue";
import Base from "./Base.vue";

type MaybeElement = ComponentPublicInstance | null;

const current = ref<MaybeElement>(null);

watchEffect(() => {
  if (current.value) {
    (current.value as InstanceType<typeof Base>).syncModelValue();
  }
});
</script>
"#,
            ),
        ],
    );

    let Some(snapshot) = snapshot_project_diagnostics(&project_root) else {
        let _ = std::fs::remove_dir_all(&project_root);
        return;
    };

    assert!(
        snapshot.iter().all(|(file, code, message)| {
            !(file == "src/Foo.vue" && *code == Some(2352) && message.contains("syncModelValue"))
        }),
        "exposed component instance casts should stay accepted, got: {snapshot:#?}"
    );

    let _ = std::fs::remove_dir_all(&project_root);
}

mod component_input_props_display;
mod component_intersections;
mod component_member_display;
mod fallthrough_spread_display;
mod legacy_external_component_props;
mod options_projection;
mod options_this_display_name;
mod with_defaults_display_name;
