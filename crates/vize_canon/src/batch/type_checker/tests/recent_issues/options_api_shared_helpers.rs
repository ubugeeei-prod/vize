//! Options API bindings and props resolve through the shared helper module in
//! a batch project. The messages are the ones the per-SFC helper copies gave:
//! no helper name reaches them.

use super::super::{BatchTypeChecker, relative_path, resolve_test_tsgo_binary};
use super::real_vue::create_project_case;
use crate::batch::{BatchTypeCheckerOptions, TypeChecker};

const CHILD: &str = r#"<template>
  <div>{{ title }} {{ size }} {{ count.toFixed(1) }}</div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue'

interface Item { id: number; name: string }

export default defineComponent({
  props: {
    title: { type: String, required: true },
    size: { type: Number, default: 0 },
    items: { type: Array as PropType<Item[]>, required: true },
    flag: { type: Boolean, required: true },
  },
  emits: ['select'],
  data() {
    return { count: 0, label: 'x' }
  },
  computed: {
    doubled(): number {
      return this.count * 2
    },
  },
  methods: {
    pick(id: number) {
      this.$emit('select', id)
    },
  },
})
</script>
"#;

const PARENT: &str = r#"<template>
  <div>
    <Child :size="'big'" :items="items" />
    <Child title="t" :items="items" />
    <Child :flag="1" />
    <Child title="ok" :size="1" :items="[{ id: 'x', name: 1 }]" flag />
    <Child title="ok" :items="items" :flag="true" :unknown-prop="1" />
    <span>{{ count.foo }} {{ notDefined }} {{ doubled.toUpperCase() }}</span>
    <button @click="selectedId = 'x'">{{ label }}</button>
    <button @click="pick('a')">x</button>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import Child from './Child.vue'

export default defineComponent({
  components: { Child },
  data() {
    return { count: 0, selectedId: 0, label: 'l', items: [{ id: 1, name: 'a' }] }
  },
  computed: {
    doubled(): number {
      return this.count * 2
    },
  },
  methods: {
    pick(id: number) {
      return id
    },
  },
})
</script>
"#;

#[test]
fn options_api_messages_keep_their_text_with_shared_helpers() {
    let Some(native) = resolve_test_tsgo_binary() else {
        assert!(
            std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none(),
            "Options API messages need the native checker"
        );
        return;
    };
    let root = create_project_case(
        "options-api-shared-helpers",
        &[("src/Child.vue", CHILD), ("src/Parent.vue", PARENT)],
    );
    let mut checker = BatchTypeChecker::with_options_and_corsa_path(
        &root,
        BatchTypeCheckerOptions::default(),
        Some(&native),
    )
    .expect("batch checker should initialize");
    checker.enable_options_api();
    checker.scan_project().expect("project scan should succeed");
    let result = checker.check_project();
    let _ = std::fs::remove_dir_all(&root);
    let mut actual: Vec<String> = result
        .expect("project check should run")
        .diagnostics
        .into_iter()
        .map(|diagnostic| {
            format!(
                "{} {:?} {}:{}: {}",
                relative_path(&root, &diagnostic.file),
                diagnostic.code,
                diagnostic.line + 1,
                diagnostic.column + 1,
                diagnostic.message
            )
        })
        .collect();
    actual.sort();
    let expected: Vec<&str> = EXPECTED.lines().collect();
    assert_eq!(actual, expected, "{}", actual.join("\n"));
}

/// The diagnostics `main` reported while every SFC declared its own helpers.
const EXPECTED: &str = r#"src/Parent.vue Some(2322) 3:13: Type 'string' is not assignable to type 'number'.
src/Parent.vue Some(2322) 5:13: Type 'number' is not assignable to type 'boolean'.
src/Parent.vue Some(2322) 6:44: Type 'string' is not assignable to type 'number'.
src/Parent.vue Some(2322) 6:53: Type 'number' is not assignable to type 'string'.
src/Parent.vue Some(2322) 9:21: Type 'string' is not assignable to type 'number'.
src/Parent.vue Some(2339) 8:20: Property 'foo' does not exist on type 'number'.
src/Parent.vue Some(2339) 8:30: Property 'notDefined' does not exist on type 'CreateComponentPublicInstanceWithMixins<ToResolvedProps<{}, {}>, {}, { count: number; selectedId: number; label: string; items: { id: number; name: string; }[]; }, { doubled(): number; }, { pick(id: number): number; }, ... 20 more ..., {}>'.
src/Parent.vue Some(2339) 8:55: Property 'toUpperCase' does not exist on type 'number'.
src/Parent.vue Some(2345) 10:26: Argument of type 'string' is not assignable to parameter of type 'number'.
src/Parent.vue Some(2345) 4:6: Argument of type '{ title: string; items: { id: number; name: string; }[]; }' is not assignable to parameter of type '{ readonly title: string; readonly size?: number | undefined; readonly items: Item[]; readonly flag: boolean; readonly onSelect?: ((...args: any[]) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { ...; } & { ...; }'.
Property 'flag' is missing in type '{ title: string; items: { id: number; name: string; }[]; }' but required in type '{ readonly title: string; readonly size?: number | undefined; readonly items: Item[]; readonly flag: boolean; readonly onSelect?: ((...args: any[]) => any) | undefined; }'.
src/Parent.vue Some(2353) 7:52: Object literal may only specify known properties, and '"unknownProp"' does not exist in type '{ readonly title: string; readonly size?: number | undefined; readonly items: Item[]; readonly flag: boolean; readonly onSelect?: ((...args: any[]) => any) | undefined; } & VNodeProps & AllowedComponentProps & ComponentCustomProps & { ...; } & { ...; }'."#;
