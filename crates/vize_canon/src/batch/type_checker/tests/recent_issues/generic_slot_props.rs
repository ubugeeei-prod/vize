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
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/computed-table-cell-names-keep-the-generic-row/src/App.vue.txt"
                )),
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
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/explicit-slot-beside-mapped-keys-keeps-its-payload/src/slots.ts.txt"
                )),
            ),
            (
                "src/Grid.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/explicit-slot-beside-mapped-keys-keeps-its-payload/src/Grid.vue.txt"
                )),
            ),
            (
                "src/Generic.vue",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/explicit-slot-beside-mapped-keys-keeps-its-payload/src/Generic.vue.txt"
                )),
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
fn packaged_generic_slot_navigation_uses_the_supplied_props() {
    let Some(native) = resolve_test_tsgo_binary() else {
        return;
    };
    let project = super::real_vue::create_project_case(
        "packaged-generic-slot-navigation",
        &[
            (
                "src/library.d.ts",
                r#"type Slots<T> = { toolbar?: () => any } & {
  [K in keyof T & string as `cell-${K}`]?: (props: { row: T }) => any
};
export declare const Rows: <T extends object>(props: { rows: T[] }) =>
  { readonly __v_isVNode: true; __ctx?: { slots: Slots<T> } };
export declare const Fixed: (props: {}) =>
  { readonly __v_isVNode: true; __ctx?: { slots: { toolbar?: () => any } } };
"#,
            ),
            (
                "src/App.vue",
                r#"<script setup lang="ts">
import { Rows, Fixed } from './library'
const rows = [{ id: 1 }]
</script>
<template>
  <Rows :rows="rows"><template #cell-id /><template #toolbar /></Rows>
  <Rows :rows="rows"><template #cell-missing /></Rows>
  <Fixed><template #toolbar /></Fixed>
  <Fixed><template #missing /></Fixed>
</template>
"#,
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&project).expect("native diagnostics");
    let expected = vec![
        (
            "src/App.vue".into(),
            Some(2339),
            "7:33:error Property 'cell-missing' does not exist on type 'Slots<{ id: number; }>'.".into(),
        ),
        (
            "src/App.vue".into(),
            Some(2339),
            "9:21:error Property 'missing' does not exist on type '{ toolbar?: (() => any) | undefined; }'.".into(),
        ),
    ];
    if diagnostics != expected {
        use crate::batch::TypeChecker;
        let mut checker = super::super::BatchTypeChecker::new(&project).expect("native project");
        checker.scan_project().expect("scan native slot project");
        let _ = checker.check_project().expect("check native slot project");
        for file in checker.virtual_files() {
            eprintln!(
                "whole native slot projection {}\n{}",
                file.original_path.display(),
                file.content
            );
        }
        let (root, config) = checker.native_project_paths_for_test();
        let output = std::process::Command::new(native)
            .args(["--noEmit", "--pretty", "false", "-p"])
            .arg(config)
            .current_dir(root)
            .output()
            .expect("direct native slot diagnostics");
        eprintln!("whole direct native slot packet: {output:?}");
    }
    let _ = std::fs::remove_dir_all(project);
    assert_eq!(diagnostics, expected);
}
