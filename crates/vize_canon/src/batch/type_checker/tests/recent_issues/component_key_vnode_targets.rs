//! A VNode used as `<component :is>` is already constructed. Its incidental
//! `key` binding is not a fresh component-prop assignment in vue-tsc.

use super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn vnode_dynamic_targets_do_not_add_component_key_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = create_project_case(
        "component-key-vnode-targets",
        &[("src/Child.vue", CHILD), ("src/App.vue", APP)],
    );
    let diagnostics = snapshot_project_diagnostics(&project).expect("check VNode key targets");
    let _ = std::fs::remove_dir_all(&project);
    assert_eq!(diagnostics.len(), 3, "{diagnostics:#?}");
    assert_eq!(
        diagnostics.iter().map(|row| row.1).collect::<Vec<_>>(),
        [Some(2322), Some(2322), Some(2339)],
        "ordinary component keys and VNode key expressions remain checked"
    );
    assert!(
        diagnostics[0].2.starts_with("12:11:error "),
        "{diagnostics:#?}"
    );
    assert!(
        diagnostics[1].2.starts_with("13:27:error "),
        "{diagnostics:#?}"
    );
    assert!(
        diagnostics[2].2.contains("Property 'missing'"),
        "{diagnostics:#?}"
    );
}

const CHILD: &str = r#"<script setup lang="ts">
const props = defineProps<{ label: string }>()
</script>
<template><span>{{ props.label }}</span></template>
"#;

const APP: &str = r#"<script setup lang="ts">
import type { VNode } from 'vue'
import Child from './Child.vue'
const node = {} as VNode
const bigintKey: bigint = 1n
const objectKey = { id: 1 }
const rows: { node: VNode; key: bigint }[] = []
</script>
<template>
  <component :is="node" :key="bigintKey" />
  <component v-for="{ node: entry, key } in rows" :is="entry" :key="key" />
  <Child :key="bigintKey" label="x" />
  <component :is="Child" :key="objectKey" label="x" />
  <component :is="node" :key="objectKey.missing" />
</template>
"#;
