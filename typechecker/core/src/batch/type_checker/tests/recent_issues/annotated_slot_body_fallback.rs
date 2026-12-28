//! Rejected v-slot annotations must not corrupt the slot body payload.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn annotated_slot_scope_uses_declared_payload_after_rejected_annotation() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let parent = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/Parent.vue.txt"
    );
    let vapor = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/Vapor.vue.txt"
    );
    let repair = |source: &str| {
        source
            .replace("count: string", "count: number")
            .replace("index: string", "index: number")
            .replace("item.count.toUpperCase()", "item.count.toFixed()")
            .replace("index.toUpperCase()", "index.toFixed()")
    };
    let root = super::real_vue::create_project_case(
        "annotated-slot-body-fallback",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/tsconfig.json.txt"
                ),
            ),
            (
                "src/Child.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/Child.vue.txt"
                ),
            ),
            (
                "src/GenericChild.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/GenericChild.vue.txt"
                ),
            ),
            (
                "src/GenericParent.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/GenericParent.vue.txt"
                ),
            ),
            (
                "src/GenericVapor.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/GenericVapor.vue.txt"
                ),
            ),
            ("src/Parent.vue", &repair(parent)),
            ("src/Vapor.vue", &repair(vapor)),
        ],
    );
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::write(root.join("src/Parent.vue"), parent).unwrap();
    std::fs::write(root.join("src/Vapor.vue"), vapor).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::write(root.join("src/Parent.vue"), repair(parent)).unwrap();
    std::fs::write(root.join("src/Vapor.vue"), repair(vapor)).unwrap();
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::remove_dir_all(root).unwrap();

    let expected = [
        (
            7,
            18,
            2345,
            "Argument of type '(_: { item: { name: string; count: string; }; }) => any' is not assignable to parameter of type '(props: { item: { name: string; count: number; }; optional?: string | undefined; }) => unknown'.\nTypes of parameters '_' and 'props' are incompatible.\nType '{ item: { name: string; count: number; }; optional?: string | undefined; }' is not assignable to type '{ item: { name: string; count: string; }; }'.\nThe types of 'item.count' are incompatible between these types.\nType 'number' is not assignable to type 'string'.",
        ),
        (
            8,
            19,
            2339,
            "Property 'toUpperCase' does not exist on type 'number'.",
        ),
        (
            18,
            23,
            2345,
            "Argument of type '(_: { index: string; }) => any' is not assignable to parameter of type '(props: { item: { label: string; }; index: number; }) => unknown'.\nTypes of parameters '_' and 'props' are incompatible.\nType '{ item: { label: string; }; index: number; }' is not assignable to type '{ index: string; }'.\nTypes of property 'index' are incompatible.\nType 'number' is not assignable to type 'string'.",
        ),
        (
            19,
            16,
            2339,
            "Property 'toUpperCase' does not exist on type 'number'.",
        ),
    ];
    let mut expected = ["src/Parent.vue", "src/Vapor.vue"]
        .into_iter()
        .flat_map(|file| {
            expected
                .into_iter()
                .map(move |(line, column, code, message)| {
                    (
                        vize_carton::String::from(file),
                        Some(code),
                        vize_carton::cstr!("{line}:{column}:error {message}"),
                    )
                })
        })
        .collect::<Vec<_>>();
    expected.sort();
    assert_eq!(diagnostics, expected);
}

#[test]
fn annotated_slot_body_preserves_generic_members_and_script_type_queries() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let generic = include_str!("../../../../../../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/explicit-slot-beside-mapped-keys-keeps-its-payload/src/Generic.vue.txt")
        .replace("{group}\"", "{group}: { group: string }\"");
    let root = super::real_vue::create_project_case(
        "annotated-slot-value-selection",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/tsconfig.json.txt"
                ),
            ),
            ("src/Generic.vue", &generic),
            (
                "src/Grid.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/explicit-slot-beside-mapped-keys-keeps-its-payload/src/Grid.vue.txt"
                ),
            ),
            (
                "src/slots.ts",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/contributor-template-contracts-14763/explicit-slot-beside-mapped-keys-keeps-its-payload/src/slots.ts.txt"
                ),
            ),
            (
                "src/Number.vue",
                r#"<script setup lang="ts">
defineSlots<{default(props: {item:number}): any}>()
</script><template><slot :item="1" /></template>"#,
            ),
            (
                "src/Parent.vue",
                r#"<script setup lang="ts">
import Numeric from './Number.vue'
const _ = { item: 1 }
</script>
<template><Numeric v-slot="props: typeof _">{{ props.item.toUpperCase() }}</Numeric></template>"#,
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let expected = [
        (
            "src/Generic.vue",
            "7:85:error Property 'missing' does not exist on type 'string'.",
        ),
        (
            "src/Parent.vue",
            "5:59:error Property 'toUpperCase' does not exist on type 'number'.",
        ),
    ]
    .map(|(path, message)| {
        (
            vize_carton::String::from(path),
            Some(2339),
            vize_carton::String::from(message),
        )
    });
    assert_eq!(diagnostics, expected);
}

#[test]
fn annotated_slot_type_query_cannot_capture_escaped_script_binding() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let broken = r#"<script setup lang="ts">
import Numeric from './Number.vue'
const _ = { item: 1 }
const __ = { item: 2 }
</script>
<template>
  <Numeric v-slot="props: typeof \u005f">{{ props.item.toUpperCase() }} {{ props.item.toFixed() }}</Numeric>
  <Numeric v-slot="props: typeof \u005f_">{{ props.item.toUpperCase() }} {{ props.item.toFixed() }}</Numeric>
</template>"#;
    let repaired = broken.replace("toUpperCase", "toFixed");
    let root = super::real_vue::create_project_case(
        "annotated-slot-escaped-query",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-body-fallback/tsconfig.json.txt"
                ),
            ),
            ("src/Parent.vue", &repaired),
            (
                "src/Number.vue",
                r#"<script setup lang="ts">
defineSlots<{default(props: {item:number}): any}>()
</script><template><slot :item="1" /></template>"#,
            ),
        ],
    );
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::write(root.join("src/Parent.vue"), broken).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::write(root.join("src/Parent.vue"), repaired).unwrap();
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::remove_dir_all(root).unwrap();

    let expected = [
        "7:56:error Property 'toUpperCase' does not exist on type 'number'.",
        "8:57:error Property 'toUpperCase' does not exist on type 'number'.",
    ]
    .map(|message| {
        (
            vize_carton::String::from("src/Parent.vue"),
            Some(2339),
            vize_carton::String::from(message),
        )
    });
    assert_eq!(diagnostics, expected);
}

#[test]
fn annotated_empty_slot_payload_reports_tuple_index_at_authored_pattern() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let parent = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-empty-payload/Parent.vue.txt"
    );
    let vapor = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-empty-payload/Vapor.vue.txt"
    );
    let repair = |source: &str| {
        source
            .replace("<Zero v-slot=", "<Zero><template #item=")
            .replace(" }}</Zero>", " }}</template></Zero>")
            .replace("toUpperCase", "toFixed")
    };
    let root = super::real_vue::create_project_case(
        "annotated-slot-empty-payload",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-empty-payload/tsconfig.json.txt"
                ),
            ),
            (
                "src/Zero.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/annotated-slot-empty-payload/Zero.vue.txt"
                ),
            ),
            ("src/Parent.vue", &repair(parent)),
            ("src/Vapor.vue", &repair(vapor)),
        ],
    );
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::write(root.join("src/Parent.vue"), parent).unwrap();
    std::fs::write(root.join("src/Vapor.vue"), vapor).unwrap();
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::write(root.join("src/Parent.vue"), repair(parent)).unwrap();
    std::fs::write(root.join("src/Vapor.vue"), repair(vapor)).unwrap();
    assert_eq!(snapshot_project_diagnostics(&root).unwrap(), []);
    std::fs::remove_dir_all(root).unwrap();

    let mismatch = "Argument of type '(_: { value: number; }) => any' is not assignable to parameter of type '() => unknown'.\nTarget signature provides too few arguments. Expected 1 or more, but got 0.";
    let tuple = "Tuple type '[]' of length '0' has no element at index '0'.";
    let expected = [
        (5, 17, 2345, mismatch),
        (5, 17, 2493, tuple),
        (
            5,
            18,
            2339,
            "Property 'value' does not exist on type 'undefined'.",
        ),
        (6, 17, 2345, mismatch),
        (6, 17, 2493, tuple),
        (6, 44, 18048, "'props' is possibly 'undefined'."),
    ];
    let mut expected = ["src/Parent.vue", "src/Vapor.vue"]
        .into_iter()
        .flat_map(|file| {
            expected
                .into_iter()
                .map(move |(line, column, code, message)| {
                    (
                        vize_carton::String::from(file),
                        Some(code),
                        vize_carton::cstr!("{line}:{column}:error {message}"),
                    )
                })
        })
        .collect::<Vec<_>>();
    expected.sort();
    assert_eq!(diagnostics, expected);
}
