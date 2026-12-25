use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

/// The reserved `key` of a `<component>` is typed through its `:is` value,
/// like `vue-tsc` does: a component constructor reports a bigint-capable key,
/// while a tag name, a `VNode`, a union with a tag name or a static `is` does
/// not. Static components and native elements still report it, and every
/// report starts at the authored `key` name.
#[test]
fn dynamic_component_keys_follow_the_is_target() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "dynamic-component-keys",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/dynamic-component-keys/tsconfig.json.txt"
                ),
            ),
            (
                "src/Child.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/dynamic-component-keys/Child.vue.txt"
                ),
            ),
            (
                "src/List.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/dynamic-component-keys/List.vue.txt"
                ),
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/dynamic-component-keys/cases.json"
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
