//! Native element prop diagnostic anchors (#3517).

use super::super::{
    create_project_case_without_node_modules, resolve_test_tsgo_binary,
    snapshot_project_diagnostics, write_test_vue_stub,
};
use crate::batch::runtime_deps::VUE_RUNTIME_DOM_STUB_TYPES;

#[test]
fn native_spread_checks_declared_values_and_respects_later_attributes() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let source = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/native-bind-spread-14227/App.vue.txt"
    );
    let root = create_project_case_without_node_modules(
        "native-spread-value-contract-14227",
        &[("src/App.vue", source)],
    );
    let node_modules = root.join("node_modules");
    write_test_vue_stub(&node_modules).expect("write isolated Vue stub");
    let types = VUE_RUNTIME_DOM_STUB_TYPES.replace(
        "export type NativeElements = Record<string, Record<string, unknown>>;",
        "export interface NativeElements { input: { disabled?: boolean | 'true' | 'false' }; div: { 'aria-haspopup'?: boolean | 'listbox' | 'dialog' }; }",
    );
    std::fs::write(node_modules.join("@vue/runtime-dom/index.d.ts"), types).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).expect("check native spread contract");
    let _ = std::fs::remove_dir_all(root);
    assert_eq!(diagnostics.len(), 4, "{diagnostics:#?}");
    insta::assert_debug_snapshot!("native_spread_value_contract", diagnostics);
}

#[test]
fn multiline_native_v_bind_anchors_at_the_attribute_name() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case_without_node_modules(
        "multiline-native-v-bind-anchor",
        &[(
            "src/App.vue",
            r#"<script setup lang="ts">
const identity = (value: HTMLElement) => value
</script>

<template>
  <span
    :ref="(el: HTMLElement) => {
      identity(el)
      return undefined
    }"
  />
</template>
"#,
        )],
    );
    let node_modules = project_root.join("node_modules");
    write_test_vue_stub(&node_modules).expect("write isolated Vue stub");
    let vue_types = VUE_RUNTIME_DOM_STUB_TYPES.replace(
        "export type NativeElements = Record<string, Record<string, unknown>>;",
        "export interface NativeElements {\n  span: { ref?: (value: Element | null) => void };\n}",
    );
    std::fs::write(node_modules.join("@vue/runtime-dom/index.d.ts"), vue_types)
        .expect("pin native span ref type");

    let snapshot = snapshot_project_diagnostics(&project_root);
    let _ = std::fs::remove_dir_all(&project_root);
    let snapshot = snapshot.expect("type-check isolated native prop project");

    assert_eq!(
        snapshot,
        vec![(
            "src/App.vue".into(),
            Some(2322),
            "7:6:error Type '(el: HTMLElement) => undefined' is not assignable to type '(value: Element | null) => void'.\nTypes of parameters 'el' and 'value' are incompatible.\nType 'Element | null' is not assignable to type 'HTMLElement'.\nType 'null' is not assignable to type 'HTMLElement'.".into(),
        )]
    );
}

/// Independent uninvoked name-check bodies still report the unknown name at
/// the 512-check boundary and the unrelated authored script error.
#[test]
fn giant_native_name_checks_keep_complete_authored_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = super::real_vue::create_project_case(
        "giant-native-name-isolation",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/giant-native-name-isolation/tsconfig.json.txt"
                ),
            ),
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/giant-native-name-isolation/App.vue.txt"
                ),
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let diagnostics: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
        .collect();
    assert_eq!(
        diagnostics,
        vec![
            (
                "src/App.vue",
                Some(2322),
                "2:7:error Type 'string' is not assignable to type 'number'."
            ),
            (
                "src/App.vue",
                Some(2353),
                "517:9:error Object literal may only specify known properties, and '\"bad-native-name\"' does not exist in type 'Partial<HTMLAttributes & ReservedProps>'."
            ),
        ]
    );
}

#[test]
fn giant_native_literal_chunks_keep_the_complete_value_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = super::real_vue::create_project_case(
        "giant-native-literal-isolation",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/giant-native-literal-isolation/tsconfig.json.txt"
                ),
            ),
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/giant-native-literal-isolation/App.vue.txt"
                ),
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let diagnostics = diagnostics
        .iter()
        .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
        .collect::<Vec<_>>();
    assert_eq!(
        diagnostics,
        vec![
            (
                "src/App.vue",
                Some(2322),
                "2:7:error Type 'string' is not assignable to type 'number'."
            ),
            (
                "src/App.vue",
                Some(2322),
                "518:9:error Type 'null' is not assignable to type 'number'."
            ),
        ]
    );
}

#[test]
fn commented_native_bindings_keep_authored_diagnostic_ranges() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let source = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/native-commented-binding-range/App.vue.txt"
    );
    let repaired = source.replace("state.missing", "state.label");
    let root = super::real_vue::create_project_case(
        "native-commented-binding-range",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/native-commented-binding-range/tsconfig.json.txt"
                ),
            ),
            ("src/App.vue", &repaired),
        ],
    );
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::write(root.join("src/App.vue"), source).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::write(root.join("src/App.vue"), &repaired).unwrap();
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::remove_dir_all(root).unwrap();
    assert_eq!(
        diagnostics,
        [(10, 7), (5, 44), (7, 11), (8, 39)].map(|(line, column)| (
            "src/App.vue".into(),
            Some(2339),
            vize_carton::cstr!("{line}:{column}:error Property 'missing' does not exist on type '{{ label: string; }}'."),
        )),
    );
}

#[test]
fn native_boundary_tokens_follow_elided_comments() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let source = r#"<script setup lang="ts">
const state = { label: 'ready' }
</script>
<template>
  <div :title="state.label + /*雪*/state.missing" />
  <div :title="state./*雪*/missing" />
  <div :title="state.// snow
missing" />
</template>
"#;
    let root = super::real_vue::create_project_case(
        "native-commented-boundary-reproduction",
        &[("src/App.vue", source)],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    assert_eq!(
        diagnostics,
        vec![
            (
                "src/App.vue".into(),
                Some(2339),
                "5:41:error Property 'missing' does not exist on type '{ label: string; }'.".into()
            ),
            (
                "src/App.vue".into(),
                Some(2339),
                "6:27:error Property 'missing' does not exist on type '{ label: string; }'.".into()
            ),
            (
                "src/App.vue".into(),
                Some(2339),
                "8:1:error Property 'missing' does not exist on type '{ label: string; }'.".into()
            ),
        ],
    );
}
