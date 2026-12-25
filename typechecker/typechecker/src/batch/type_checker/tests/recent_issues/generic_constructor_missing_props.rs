use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

/// The whole-props check of a generic constructor usage reads the instance
/// that the usage's props construct, as vue-tsc's `new Component({ ... })`
/// does, instead of the last construct signature's erased parameters. A
/// missing prop is reported against the bound payload, and a prop that
/// disagrees with the inferred type parameter is rejected. Usages without a
/// prop to infer from, and non-generic components, keep their diagnostics.
#[test]
fn generic_constructor_missing_props_read_the_bound_instance() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "generic-constructor-missing-props",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-missing-props/tsconfig.json.txt"
                ),
            ),
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-missing-props/App.vue.txt"
                ),
            ),
            (
                "src/Child.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-missing-props/Child.vue.txt"
                ),
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-missing-props/cases.json"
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
    super::component_intersections::adjust(expected.iter_mut().map(|row| &mut row.2), 2);
    expected.sort();
    assert_eq!(diagnostics, expected);
}
