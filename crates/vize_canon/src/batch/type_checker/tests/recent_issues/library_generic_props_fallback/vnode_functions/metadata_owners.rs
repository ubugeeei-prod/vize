//! Explicit resolver ownership keeps its declared-prop fallback and attribute policy.

use super::{Diagnostics, OPTIONS, resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_carton::cstr;

const LIBS: &str = r#"import type { VNode } from 'vue';
type Props = { value: string; render: (item: string) => string };
export declare const FallbackOwner: ((props: Props) => VNode) & { __vizeResolveProps: number };
"#;

fn check(name: &str, app: &str) -> Diagnostics {
    let root = super::super::super::real_vue::create_project_case(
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
fn explicit_resolver_fallback_keeps_declared_callbacks_and_data_attributes() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // PropsResolver already handles a non-callable metadata value by falling
    // back to the component's own props. The plain-VNode path must not erase
    // that owner or replace its existing global-attribute policy.
    let actual = check(
        "vnode-functions-explicit-fallback-valid",
        r#"<script setup lang="ts">
import { FallbackOwner } from './libs';
</script>
<template>
  <FallbackOwner value="valid" :render="item => item.toUpperCase()" :data-index="0" />
</template>
"#,
    );
    assert_eq!(
        actual,
        Vec::new(),
        "the existing explicit owner stays intact"
    );
}

#[test]
fn explicit_resolver_fallback_retains_all_declared_value_and_callback_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-explicit-fallback-invalid",
        r#"<script setup lang="ts">
import { FallbackOwner } from './libs';
</script>
<template>
  <FallbackOwner :value="1" :render="item => item.missing" />
</template>
"#,
    );
    let expected: Diagnostics = vec![
        (
            "src/App.vue".into(),
            Some(2322),
            cstr!("5:26:error Type 'number' is not assignable to type 'string'."),
        ),
        (
            "src/App.vue".into(),
            Some(2339),
            cstr!("5:51:error Property 'missing' does not exist on type 'string'."),
        ),
    ];
    assert_eq!(actual, expected, "all declared owner errors stay precise");
}
