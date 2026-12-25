use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

/// A `<template #name>` on a generic child is checked against the slots the
/// child declares, as it is on a non-generic child: an unknown name is
/// reported at its bytes, while declared slots, scoped slot payloads and slot
/// names that depend on a type argument stay valid.
#[test]
fn generic_children_report_unknown_slot_names() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "generic-slot-names",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-slot-names/tsconfig.json.txt"
                ),
            ),
            (
                "src/GenericBox.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-slot-names/GenericBox.vue.txt"
                ),
            ),
            (
                "src/GenericList.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-slot-names/GenericList.vue.txt"
                ),
            ),
            (
                "src/GenericTable.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-slot-names/GenericTable.vue.txt"
                ),
            ),
            (
                "src/UseGeneric.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-slot-names/UseGeneric.vue.txt"
                ),
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/generic-slot-names/cases.json"
    ))
    .unwrap();
    let mut expected: Vec<_> = cases["cases"][0]["diagnostics"]
        .as_array()
        .unwrap()
        .iter()
        .map(|diagnostic| {
            (
                vize_carton::String::from(diagnostic["file"].as_str().unwrap()),
                Some(u32::try_from(diagnostic["code"].as_u64().unwrap()).unwrap()),
                vize_carton::cstr!(
                    "{}:{}:error {}",
                    diagnostic["line"],
                    diagnostic["column"],
                    diagnostic["message"].as_str().unwrap()
                ),
            )
        })
        .collect();
    // snapshot_project_diagnostics orders complete tuples by file, code and message.
    expected.sort();
    assert_eq!(diagnostics, expected);
}
