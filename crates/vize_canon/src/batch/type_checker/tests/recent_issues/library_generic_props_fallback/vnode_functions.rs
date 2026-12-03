//! Real VNode functions keep their call signature; other prop owners retain theirs.

use super::{Diagnostics, resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_carton::cstr;

mod contexts;
mod metadata_owners;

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

type TypeValueProps<T> = { type: T; render: (item: T) => string };
export declare const TypeValue: <T>(props: TypeValueProps<T>) => VNode;
export declare const LibraryTypeValue: <T>(props: TypeValueProps<T>) => VNode & { __ctx?: { props: TypeValueProps<T> } };
type TypeCallbackProps<T> = { value: T; type: (item: T) => string };
export declare const TypeCallback: <T>(props: TypeCallbackProps<T>) => VNode;
export declare const LibraryTypeCallback: <T>(props: TypeCallbackProps<T>) => VNode & { __ctx?: { props: TypeCallbackProps<T> } };

type ContextValueProps<T> = { value: T; __ctx: { props: { label: number } }; render: (item: T) => string };
export declare const ContextValue: <T>(props: ContextValueProps<T>) => VNode;
export declare const LibraryContextValue: <T>(props: ContextValueProps<T>) => VNode & { __ctx?: { props: ContextValueProps<T> } };
type ContextCallbackProps<T> = { value: T; __ctx: (item: T) => string };
export declare const ContextCallback: <T>(props: ContextCallbackProps<T>) => VNode;
export declare const LibraryContextCallback: <T>(props: ContextCallbackProps<T>) => VNode & { __ctx?: { props: ContextCallbackProps<T> } };
export declare const NoProps: () => VNode;
export declare const RequiredCtx: (props: { value: string }, ctx: { attrs: unknown }) => VNode;
export declare const OptionalCtx: (props: { value: string }, ctx?: { attrs: unknown }) => VNode;
export declare const OptionalProps: (props?: { value: string }) => VNode;
export declare const RestOnly: (...args: unknown[]) => VNode;

type ExplicitResolverProps<T> = { value: T; render: (item: T) => string };
export declare const ExplicitResolver: (<T>(props: ExplicitResolverProps<T>) => VNode) & {
  __vizeResolveProps: <const T>(props: ExplicitResolverProps<T>) => { __ctx: { props: ExplicitResolverProps<T> } };
};
export declare function onlyAlpha(value: "Alpha"): string;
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

#[test]
fn vnode_return_fields_do_not_capture_authored_type_props() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-type-props-valid",
        r#"<script setup lang="ts">
import { LibraryTypeCallback, LibraryTypeValue, TypeCallback, TypeValue } from "./libs";
</script>
<template>
  <TypeValue :type="{ name: 'Alpha' }" :render="item => item.name" />
  <LibraryTypeValue :type="{ name: 'Alpha' }" :render="item => item.name" />
  <TypeCallback :value="{ name: 'Alpha' }" :type="item => item.name" />
  <LibraryTypeCallback :value="{ name: 'Alpha' }" :type="item => item.name" />
</template>
"#,
    );
    assert_eq!(
        actual,
        Vec::new(),
        "VNode.type is not the authored prop type"
    );
}

#[test]
fn authored_type_props_keep_their_inferred_callback_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-type-props-invalid",
        r#"<script setup lang="ts">
import { LibraryTypeCallback, LibraryTypeValue, TypeCallback, TypeValue } from "./libs";
</script>
<template>
  <TypeValue :type="{ name: 'Alpha' }" :render="item => item.missing" />
  <LibraryTypeValue :type="{ name: 'Alpha' }" :render="item => item.missing" />
  <TypeCallback :value="{ name: 'Alpha' }" :type="item => item.missing" />
  <LibraryTypeCallback :value="{ name: 'Alpha' }" :type="item => item.missing" />
</template>
"#,
    );
    let expected: Diagnostics = [(5, 62), (6, 69), (7, 64), (8, 71)]
        .map(|(line, column)| {
            (
                "src/App.vue".into(),
                Some(2339),
                cstr!("{line}:{column}:error Property 'missing' does not exist on type '{{ name: string; }}'."),
            )
        })
        .into();
    assert_eq!(
        actual, expected,
        "the four authored callback rows stay exact"
    );
}
