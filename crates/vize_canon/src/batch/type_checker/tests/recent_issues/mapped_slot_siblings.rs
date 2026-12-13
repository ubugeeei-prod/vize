//! #14795: Parameterless slots preserve computed generic payloads.

use super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn mapped_slot_siblings() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "mapped-slot-siblings-14795",
        &[
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/mapped-slot-siblings-14795/App.vue.txt"
                ),
            ),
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
    assert_eq!(result, Some(Vec::new()));
}
