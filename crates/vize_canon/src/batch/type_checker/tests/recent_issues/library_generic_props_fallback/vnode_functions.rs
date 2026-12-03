//! Real VNode functions keep their call signature; other prop owners retain theirs.

use super::{Diagnostics, resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_carton::cstr;

const LIBS: &str = r#"import type { VNode } from "vue";

type GenericProps<T> = { items: T[]; render: (item: T) => string };
export declare const Generic: <T>(props: GenericProps<T>) => VNode;
export declare const Library: <T>(props: GenericProps<T>) => VNode & {
  __ctx?: { props: GenericProps<T>; attrs: any };
};
export declare const Hybrid: {
  new (props: { value: string }): { $props: { value: string } };
  <T>(props: { value: T }): VNode;
};
export declare const Marked: ((props: { value: string }) => VNode) & {
  readonly __vizeComponentMarker: true;
};
export declare const Checked: ((props: { value: string }) => VNode) & {
  __vizeCheck: (props: { value: string }) => VNode;
};
export declare const AnyResult: (props: { value: string }) => any;
export declare const UnknownResult: (props: { value: string }) => unknown;
export declare const PrimitiveResult: (props: { value: string }) => number;
export declare const ArrayResult: (props: { value: string }) => VNode[];
export declare const WeakResult: (props: { value: string }) => {
  readonly __v_isVNode: true;
};
export declare const ShapeResult: (props: { value: string }) => {
  type: "div"; props: null; key: null; children: null; component: null; el: null;
};
export declare const AnyComponent: any;
"#;

const OPTIONS: &str = r#"{
  "compilerOptions": {
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "noEmit": true,
    "skipLibCheck": true,
    "strict": true,
    "target": "ESNext",
    "types": []
  },
  "vueCompilerOptions": { "checkUnknownProps": true },
  "include": ["src/**/*.vue", "src/**/*.ts"]
}
"#;

fn check(name: &str, app: &str) -> Diagnostics {
    let root = super::super::real_vue::create_project_case(
        name,
        &[
            ("tsconfig.json", OPTIONS),
            ("src/libs.ts", LIBS),
            ("src/App.vue", app),
        ],
    );
    let actual = snapshot_project_diagnostics(&root)
        .expect("the native checker must return the complete real-Vue packet");
    let _ = std::fs::remove_dir_all(root);
    actual
}

#[test]
fn real_vnode_functions_preserve_generic_callback_inference() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-valid-callbacks",
        r#"<script setup lang="ts">
import { Generic, Library } from "./libs";
</script>
<template>
  <Generic :items="[{ name: 'Alpha' }]" :render="item => item.name" />
  <Library :items="[{ name: 'Alpha' }]" :render="item => item.name" />
</template>
"#,
    );
    assert_eq!(actual, Vec::new(), "valid callbacks must stay contextual");
}

#[test]
fn real_vnode_functions_report_inferred_callback_member_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-invalid-callbacks",
        r#"<script setup lang="ts">
import { Generic, Library } from "./libs";
</script>
<template>
  <Generic :items="[{ name: 'Alpha' }]" :render="item => item.missing" />
  <Library :items="[{ name: 'Alpha' }]" :render="item => item.missing" />
</template>
"#,
    );
    let expected: Diagnostics = [5, 6]
        .map(|line| {
            (
                "src/App.vue".into(),
                Some(2339),
                cstr!("{line}:63:error Property 'missing' does not exist on type '{{ name: string; }}'."),
            )
        })
        .into();
    assert_eq!(
        actual, expected,
        "both inferred callback packets stay exact"
    );
}

#[test]
fn vnode_function_detection_preserves_other_declared_prop_contracts() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-other-prop-owners",
        r#"<script setup lang="ts">
import { AnyResult, ArrayResult, Checked, Hybrid, Marked, PrimitiveResult, ShapeResult, UnknownResult, WeakResult } from "./libs";
</script>
<template>
  <Hybrid :value="1" />
  <Marked :value="1" />
  <Checked :value="1" />
  <AnyResult :value="1" />
  <UnknownResult :value="1" />
  <PrimitiveResult :value="1" />
  <ArrayResult :value="1" />
  <WeakResult :value="1" />
  <ShapeResult :value="1" />
</template>
"#,
    );
    // In particular, the hybrid's generic call accepts a number, but its
    // constructor/$props contract requires a string. It must still reject it.
    let mut expected: Diagnostics = [
        (5, 12),
        (6, 12),
        (7, 13),
        (8, 15),
        (9, 19),
        (10, 21),
        (11, 17),
        (12, 16),
        (13, 17),
    ]
    .map(|(line, column)| {
        (
            "src/App.vue".into(),
            Some(2322),
            cstr!("{line}:{column}:error Type 'number' is not assignable to type 'string'."),
        )
    })
    .into();
    expected.sort();
    assert_eq!(actual, expected, "no other declared contract may widen");
}

#[test]
fn non_vnode_prop_owners_keep_existing_data_attribute_fallthrough() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // This is Canon's existing native-attribute policy. vue-tsc's strict
    // function-component policy differs; these are compatibility controls,
    // while the genuine-VNode successor separately pins the reference rows.
    let actual = check(
        "vnode-functions-existing-data-attrs",
        r#"<script setup lang="ts">
import { AnyComponent, AnyResult, ArrayResult, Checked, Hybrid, Marked, PrimitiveResult, ShapeResult, UnknownResult, WeakResult } from "./libs";
</script>
<template>
  <Hybrid value="valid" :data-index="0" />
  <Marked value="valid" :data-index="0" />
  <Checked value="valid" />
  <AnyResult value="valid" :data-index="0" />
  <UnknownResult value="valid" :data-index="0" />
  <PrimitiveResult value="valid" :data-index="0" />
  <ArrayResult value="valid" :data-index="0" />
  <WeakResult value="valid" :data-index="0" />
  <ShapeResult value="valid" :data-index="0" />
  <AnyComponent :value="1" arbitrary-attribute="valid" />
</template>
"#,
    );
    assert_eq!(actual, Vec::new(), "existing data attrs must remain valid");
}
