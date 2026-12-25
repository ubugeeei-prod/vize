//! The props object is the local `defineProps` initializes, whatever its name.

use super::{findings, lint_sfc, none, span_for};
use vize_linter_rule::diagnostic::Severity;

const RENAMED: &str = include_str!(
    "../../../../../../tests/_fixtures/differential/linter/no-mutating-props-object-local/RenamedLocal.vue.txt"
);
const READONLY_STATE: &str = include_str!(
    "../../../../../../tests/_fixtures/differential/linter/no-mutating-props-object-local/ReadonlyState.vue.txt"
);

#[test]
fn reports_template_mutations_through_a_renamed_props_local() {
    let (count_start, count_end) = span_for(RENAMED, "p.count\" type");
    let (name_start, name_end) = span_for(RENAMED, "p.user.name");
    let (open_start, open_end) = span_for(RENAMED, "p.open = false");
    let (update_start, update_end) = span_for(RENAMED, "p.count++");
    assert_eq!(
        findings(&lint_sfc(RENAMED)),
        vec![
            (
                "vue/no-mutating-props",
                Severity::Error,
                count_start,
                count_end - "\" type".len() as u32,
                "Unexpected mutation of prop 'p.count' via v-model",
            ),
            (
                "vue/no-mutating-props",
                Severity::Error,
                name_start,
                name_end,
                "Unexpected mutation of prop 'p.user.name' via v-model",
            ),
            (
                "vue/no-mutating-props",
                Severity::Error,
                open_start,
                open_end,
                "Unexpected mutation of prop 'p.open' in an inline handler",
            ),
            (
                "vue/no-mutating-props",
                Severity::Error,
                update_start,
                update_end,
                "Unexpected mutation of prop 'p.count' in an inline handler",
            ),
        ]
    );
}

#[test]
fn reports_runtime_props_through_a_renamed_local() {
    let sfc = r#"<script setup>
const item = defineProps({ open: Boolean, label: String });
</script>

<template>
  <button type="button" @click="item.open = !item.open">{{ item.label }}</button>
</template>
"#;
    let (start, end) = span_for(sfc, "item.open = !item.open");
    assert_eq!(
        findings(&lint_sfc(sfc)),
        vec![(
            "vue/no-mutating-props",
            Severity::Error,
            start,
            end,
            "Unexpected mutation of prop 'item.open' in an inline handler",
        )]
    );
}

#[test]
fn a_binding_named_props_that_no_macro_initializes_is_not_the_props_object() {
    assert_eq!(findings(&lint_sfc(READONLY_STATE)), none());

    // The macro local is `p`; `props` here is ordinary reactive state.
    let sfc = r#"<script setup lang="ts">
import { reactive, readonly } from "vue";
const p = defineProps<{ count: number }>();
const props = readonly(reactive({ count: p.count }));
</script>

<template>
  <button type="button" @click="props.count++">{{ props.count }}</button>
</template>
"#;
    assert_eq!(findings(&lint_sfc(sfc)), none());
}

#[test]
fn template_aliases_shadow_a_renamed_props_local() {
    let sfc = r#"<script setup lang="ts">
const p = defineProps<{ rows: { done: boolean }[] }>();
</script>

<template>
  <label v-for="p in rows" :key="p.done">
    <input v-model="p.done" type="checkbox">
  </label>
</template>
"#;
    assert_eq!(findings(&lint_sfc(sfc)), none());
}
