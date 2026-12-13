//! #14795: Parameterless slots preserve computed generic payloads.

use super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_carton::String;

#[test]
fn mapped_slot_siblings() {
    check_payload("mapped-slot-siblings-14795", APP, Vec::new());
}

#[test]
fn mapped_slot_rejects_unknown_payload_property() {
    check_payload(
        "mapped-slot-missing-property-14795",
        &APP.replace("item.title", "item.missing"),
        vec![(
            "src/App.vue".into(),
            Some(2339),
            "8:41:error Property 'missing' does not exist on type 'T'.".into(),
        )],
    );
}

const APP: &str = include_str!(
    "../../../../../../../tests/_fixtures/differential/typechecker/mapped-slot-siblings-14795/App.vue.txt"
);

fn check_payload(name: &str, app: &str, expected: Vec<(String, Option<u32>, String)>) {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        name,
        &[
            ("src/App.vue", app),
            (
                "src/List.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/mapped-slot-siblings-14795/List.vue.txt"
                ),
            ),
            (
                "src/types.ts",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/mapped-slot-siblings-14795/types.ts.txt"
                ),
            ),
        ],
    );
    let result = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    assert_eq!(result, Some(expected));
}
