//! #13239: inside a generic parent, a generic child's slot props were
//! `unknown` when the child's slot record keys depend on the parent's type
//! parameter (Nuxt UI's `UTable` `DynamicCellSlots`).
//!
//! The parent passes its still-generic `TItem[]`, so the child's slot record
//! is `CellSlots<TItem, keyof TItem>` and the checker defers the payload. The
//! deferred payload's constraint must stay `{ row: { original: TItem } }`.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

macro_rules! reported {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/generic-slot-props-13239/",
            $path
        ))
    };
}

/// The reporter's files pass, as do a plain `Record<string, F>`, an exact key
/// union, Nuxt UI's whole `TableSlots` intersection and both dynamic slot
/// names. The one control reads a member `TItem` lacks, which proves the
/// payload is typed rather than `any`. Before the fix every scope but the plain
/// record one was TS2339 on `row`.
#[test]
fn generic_child_slot_props_are_inferred_inside_a_generic_parent() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "generic-slot-props-13239",
        &[
            ("tsconfig.json", reported!("tsconfig.json.txt")),
            ("src/components.d.ts", reported!("src/components.d.ts.txt")),
            ("src/my-table.vue", reported!("src/my-table.vue.txt")),
            ("src/plain-table.vue", reported!("src/plain-table.vue.txt")),
            ("src/exact-table.vue", reported!("src/exact-table.vue.txt")),
            ("src/ui-table.vue", reported!("src/ui-table.vue.txt")),
            (
                "src/generic-outer.vue",
                reported!("src/generic-outer.vue.txt"),
            ),
            ("src/plain-outer.vue", reported!("src/plain-outer.vue.txt")),
            (
                "src/generic-variants.vue",
                reported!("src/generic-variants.vue.txt"),
            ),
        ],
    );
    let snapshot = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    let Some(snapshot) = snapshot else {
        return;
    };
    let rows: Vec<_> = snapshot
        .iter()
        .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
        .collect();
    assert_eq!(
        rows,
        vec![(
            "src/generic-variants.vue",
            Some(2339),
            "21:52:error Property 'missing' does not exist on type 'TItem'."
        )],
        "{snapshot:?}"
    );
}

#[test]
fn computed_table_cell_names_keep_the_generic_row() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "computed-table-cell-names",
        &[
            ("src/UiTable.vue", reported!("src/ui-table.vue.txt")),
            (
                "src/App.vue",
                r#"<script setup lang="ts" generic="T extends { name: string }">
import UiTable from './UiTable.vue'
defineProps<{ items: T[], cols: (keyof T & string)[] }>()
</script>
<template>
  <UiTable :data="items">
    <template v-for="col in cols" :key="col" #[`${col}-cell`]="cell">
      {{ cell.row.original.name }}
      {{ cell.row.original.missing }}
    </template>
  </UiTable>
</template>"#,
            ),
        ],
    );
    let result = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    let rows = result.expect("native diagnostics");
    assert_eq!(
        rows,
        vec![(
            "src/App.vue".into(),
            Some(2339),
            "9:28:error Property 'missing' does not exist on type 'T'.".into(),
        )]
    );
}

#[test]
fn explicit_slot_beside_mapped_keys_keeps_its_payload() {
    if super::super::resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "explicit-slot-beside-mapped-keys",
        &[
            (
                "src/slots.ts",
                r##"type Keys<T> = keyof T & string
type Cell<T> = `${Keys<T>}-cell`
type Header<T> = `${Keys<T>}-header`
export type Slots<T> = {
 'group-label'?: (p:{group:string})=>any
} & { [K in Cell<T>]?: (p:{row:T})=>any } & { [K in Header<T>]?: (p:{column:string})=>any }"##,
            ),
            (
                "src/Grid.vue",
                r##"<script setup lang="ts" generic="T extends object">
defineProps<{items:T[]}>()
import type { Slots } from "./slots"
defineSlots<Slots<T>>()
</script>
<template><div/></template>"##,
            ),
            (
                "src/Generic.vue",
                r##"<script setup lang="ts" generic="T extends {name:string}">
import Grid from './Grid.vue'
defineProps<{items:T[]}>()
</script>
<template>
<Grid :items="items">
<template #group-label="{group}">{{group.toUpperCase()}} {{group.missing}}</template>
</Grid>
</template>"##,
            ),
        ],
    );
    let result = super::super::snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(&project);
    let diagnostics = result.expect("native diagnostics");
    assert_eq!(
        diagnostics,
        vec![(
            "src/Generic.vue".into(),
            Some(2339),
            "7:66:error Property 'missing' does not exist on type 'string'.".into(),
        )]
    );
}

#[test]
fn closed_generic_slot_map_preserves_both_reported_payloads() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "closed-generic-slots-14770",
        &[
            (
                "src/slots.ts",
                r##"type Keys<T> = keyof T & string
type Cell<T> = `${Keys<T>}-cell`
type Header<T> = `${Keys<T>}-header`
export type Slots<T> = {
 'group-label'?: (p:{group:string})=>any
} & { [K in Cell<T>]?: (p:{row:T})=>any } & { [K in Header<T>]?: (p:{column:string})=>any }"##,
            ),
            (
                "src/Grid.vue",
                r##"<script setup lang="ts" generic="T extends object">
defineProps<{items:T[]}>()
import type { Slots } from "./slots"
defineSlots<Slots<T>>()
</script>
<template><div/></template>"##,
            ),
            (
                "src/Generic.vue",
                r##"<script setup lang="ts" generic="T extends {name:string}">
import Grid from './Grid.vue'
defineProps<{items:T[]}>()
const slotName='name-cell' as `${keyof T & string}-cell`
</script>
<template>
<Grid :items="items">
<template #group-label="{group}">{{group}}</template>
<template #[slotName]="{row}">{{row.name}}</template>
</Grid>
</template>"##,
            ),
        ],
    );
    let result = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    assert_eq!(result, Some(Vec::new()));
}
