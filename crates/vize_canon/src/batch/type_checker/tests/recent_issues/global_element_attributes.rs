//! #14794: Global HTMLElement constructors accept custom attributes.

use super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

#[test]
fn global_element_attributes() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::real_vue::create_project_case(
        "global-element-attributes-14794",
        &[
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/global-element-attributes-14794/App.vue.txt"
                ),
            ),
            (
                "src/global.d.ts",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/global-element-attributes-14794/global.d.ts.txt"
                ),
            ),
        ],
    );
    let result = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    assert_eq!(result, Some(Vec::new()));
}
