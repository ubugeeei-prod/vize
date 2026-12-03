//! Parameter-owned metadata unwraps once; unrelated function arities keep their policy.

use super::{Diagnostics, check, resolve_test_tsgo_binary};
use vize_carton::cstr;

#[test]
fn authored_context_props_stay_owned_by_the_original_function_parameter() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-authored-context-valid",
        r#"<script setup lang="ts">
import { ContextCallback, ContextValue, LibraryContextCallback, LibraryContextValue } from "./libs";
</script>
<template>
  <ContextValue :value="{ name: 'Alpha' }" :__ctx="{ props: { label: 1 } }" :render="item => item.name" />
  <LibraryContextValue :value="{ name: 'Alpha' }" :__ctx="{ props: { label: 1 } }" :render="item => item.name" />
  <ContextCallback :value="{ name: 'Alpha' }" :__ctx="item => item.name" />
  <LibraryContextCallback :value="{ name: 'Alpha' }" :__ctx="item => item.name" />
</template>
"#,
    );
    assert_eq!(actual, Vec::new(), "authored __ctx is a prop, not metadata");
}

#[test]
fn authored_context_props_retain_all_inferred_callback_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-authored-context-invalid",
        r#"<script setup lang="ts">
import { ContextCallback, ContextValue, LibraryContextCallback, LibraryContextValue } from "./libs";
</script>
<template>
  <ContextValue :value="{ name: 'Alpha' }" :__ctx="{ props: { label: 1 } }" :render="item => item.missing" />
  <LibraryContextValue :value="{ name: 'Alpha' }" :__ctx="{ props: { label: 1 } }" :render="item => item.missing" />
  <ContextCallback :value="{ name: 'Alpha' }" :__ctx="item => item.missing" />
  <LibraryContextCallback :value="{ name: 'Alpha' }" :__ctx="item => item.missing" />
</template>
"#,
    );
    let expected: Diagnostics = [(5, 99), (6, 106), (7, 68), (8, 75)]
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
        "the complete authored-context packet stays exact"
    );
}

#[test]
fn other_function_arities_keep_the_existing_attribute_policy() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // Zero-argument, required-context and rest-only functions retain Canon's
    // prior fallthrough policy. Optional props/context are callable with one
    // props object and must not introduce TS2554. This is not Vue-tsc parity.
    let actual = check(
        "vnode-functions-compatible-arities",
        r#"<script setup lang="ts">
import { NoProps, OptionalCtx, OptionalProps, RequiredCtx, RestOnly } from "./libs";
</script>
<template>
  <NoProps id="valid" :data-index="0" />
  <RequiredCtx value="valid" :data-index="0" />
  <RestOnly id="valid" :data-index="0" />
  <OptionalCtx value="valid" />
  <OptionalProps value="valid" />
</template>
"#,
    );
    assert_eq!(
        actual,
        Vec::new(),
        "function arities must not create false errors"
    );
}

#[test]
fn arity_guards_do_not_widen_declared_prop_values() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-arity-value-errors",
        r#"<script setup lang="ts">
import { OptionalCtx, OptionalProps, RequiredCtx } from "./libs";
</script>
<template>
  <RequiredCtx :value="1" />
  <OptionalCtx :value="1" />
  <OptionalProps :value="1" />
</template>
"#,
    );
    // Vue-tsc's zero-call normalization drops OptionalProps' value contract;
    // Canon already checks it. Retain all three existing typed value rows.
    let expected: Diagnostics = [(5, 17), (6, 17), (7, 19)]
        .map(|(line, column)| {
            (
                "src/App.vue".into(),
                Some(2322),
                cstr!("{line}:{column}:error Type 'number' is not assignable to type 'string'."),
            )
        })
        .into();
    assert_eq!(
        actual, expected,
        "all declared value contracts remain checked"
    );
}

#[test]
fn explicit_callback_resolvers_keep_their_existing_inference_priority() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // Canon's explicit resolver owns this const-generic parameter. Vue-tsc
    // does not consume this metadata; its ordinary call is not this oracle.
    let actual = check(
        "vnode-functions-explicit-resolver-valid",
        r#"<script setup lang="ts">
import { ExplicitResolver, onlyAlpha } from './libs';
</script>
<template>
  <ExplicitResolver :value="{ name: 'Alpha' }" :render="item => onlyAlpha(item.name)" />
</template>
"#,
    );
    assert_eq!(
        actual,
        Vec::new(),
        "the explicit owner preserves literal inference"
    );
}

#[test]
fn explicit_callback_resolvers_keep_the_complete_member_error() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let actual = check(
        "vnode-functions-explicit-resolver-invalid",
        r#"<script setup lang="ts">
import { ExplicitResolver, onlyAlpha } from './libs';
</script>
<template>
  <ExplicitResolver :value="{ name: 'Alpha' }" :render="item => item.missing" />
</template>
"#,
    );
    let expected: Diagnostics = vec![(
        "src/App.vue".into(),
        Some(2339),
        cstr!(
            "5:70:error Property 'missing' does not exist on type '{{ readonly name: \"Alpha\"; }}'."
        ),
    )];
    assert_eq!(
        actual, expected,
        "the explicit owner retains the entire diagnostic vector"
    );
}
