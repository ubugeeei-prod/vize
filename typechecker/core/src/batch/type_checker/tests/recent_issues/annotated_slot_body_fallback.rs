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
