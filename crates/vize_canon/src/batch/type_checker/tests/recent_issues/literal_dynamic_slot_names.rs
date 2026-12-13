use super::super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn literal_template_slot_name_uses_index_signature_payload() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project_root = create_project_case(
        "literal-template-slot-name",
        &[
            (
                "src/CmsListTable.vue",
                r#"<script setup lang="ts" generic="T extends { name: string }">
type Header = { key: string };
defineProps<{ items: T[] }>();
defineSlots<{
  actions?(): unknown;
  [key: `item.${string}`]: ((props: { item: T; header: Header }) => unknown) | undefined;
}>();
</script>

<template>
  <slot
    v-for="item in items"
    :key="item.name"
    :name="`item.${item.name}`"
    :item="item"
    :header="{ key: item.name }"
  />
</template>
"#,
            ),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
import CmsListTable from './CmsListTable.vue';

type User = { name: string; email: string };
const users: User[] = [];

function takesUser(value: User) {
  return value.email;
}
function takesHeader(value: { key: string }) {
  return value.key;
}
</script>

<template>
  <CmsListTable :items="users">
    <template #[`item.name`]="{ item, header }">
      {{ takesUser(item) }}{{ takesHeader(header) }}{{ item.name }}
    </template>
  </CmsListTable>
</template>
"#,
            ),
        ],
    );

    let Some(snapshot) = snapshot_project_diagnostics(&project_root) else {
        let _ = std::fs::remove_dir_all(&project_root);
        return;
    };
    let _ = std::fs::remove_dir_all(&project_root);

    assert!(
        snapshot.is_empty(),
        "literal template slot names should resolve typed payloads: {snapshot:#?}"
    );
}

#[test]
fn named_slot_keeps_its_payload_beside_a_dynamic_outlet() {
    if super::super::resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "named-slot-keeps-its-payload-beside-a-dynamic-outlet",
        &[
            (
                "src/Toolbar.vue",
                r##"<script setup lang="ts">
defineProps<{name:string}>()
</script>
<template><slot name="search" :short="true" /><slot :name="name" :width="20" /></template>"##,
            ),
            (
                "src/App.vue",
                r##"<script setup lang="ts">
import Toolbar from './Toolbar.vue'
</script>
<template><Toolbar name="extra"><template #search="{ short }">{{ short }}</template></Toolbar></template>"##,
            ),
        ],
    );
    let result = super::super::snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(&project);
    let diagnostics = result.expect("native diagnostics");
    assert!(diagnostics.is_empty(), "{diagnostics:?}");
}

#[test]
fn nested_outlets_keep_explicit_slot_keys() {
    if super::super::resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "nested-outlets-keep-explicit-slot-keys",
        &[
            (
                "src/App.vue",
                r##"<script setup lang="ts">
import Toolbar from './Toolbar.vue'
</script>
<template><Toolbar name="extra"><template #search="{ short }">{{ short.valueOf() }} {{ short.missing }}</template>
  <template #extra="{ width }">{{ width.toFixed() }}</template>
</Toolbar></template>
"##,
            ),
            (
                "src/Toolbar.vue",
                r##"<script setup lang="ts">
defineProps<{name:string}>()
</script>
<template>
  <div v-for="n in 2" :key="n">
    <slot name="search" :short="n === 1" />
    <slot :name="name" :width="n" />
  </div>
</template>"##,
            ),
        ],
    );
    let result = super::super::snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    let diagnostics = result.expect("native diagnostics");
    assert_eq!(diagnostics.len(), 1, "{diagnostics:?}");
    assert_eq!(diagnostics[0].1, Some(2339));
    assert!(
        diagnostics[0]
            .2
            .contains("'missing' does not exist on type 'boolean'"),
        "{diagnostics:?}"
    );
}
