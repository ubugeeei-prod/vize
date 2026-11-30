use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

/// An inline callback prop of a generic constructor is typed from the instance
/// that the usage's other props construct, as vue-tsc's `new Component({ ... })`
/// does, instead of the last construct signature's erased parameters. The
/// diagnostics are vue-tsc 3.3.14's on the same file.
#[test]
fn generic_constructor_callback_props_read_the_bound_instance() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "generic-constructor-callback-props",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-callback-props/tsconfig.json.txt"
                ),
            ),
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-callback-props/App.vue.txt"
                ),
            ),
            (
                "src/Factory.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-callback-props/Factory.vue.txt"
                ),
            ),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let diagnostics: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
        .collect();
    let mut expected = vec![
        (
            "src/App.vue",
            Some(2551),
            "14:47:error Property 'toFixed' does not exist on type 'string'. Did you mean 'fixed'?",
        ),
        (
            "src/App.vue",
            Some(2322),
            "16:24:error Type '(value: string) => number' is not assignable to type '(value: string) => string'.\nType 'number' is not assignable to type 'string'.",
        ),
        (
            "src/App.vue",
            Some(2322),
            "17:24:error Type '(value: string) => number' is not assignable to type '(value: string) => string'.\nType 'number' is not assignable to type 'string'.",
        ),
        (
            "src/App.vue",
            Some(2551),
            "20:47:error Property 'toFixed' does not exist on type 'string'. Did you mean 'fixed'?",
        ),
        (
            "src/App.vue",
            Some(2322),
            "21:21:error Type '(value: number) => string' is not assignable to type '(value: number) => number'.\nType 'string' is not assignable to type 'number'.",
        ),
        (
            "src/App.vue",
            Some(2339),
            "23:45:error Property 'missing' does not exist on type '{ name: string; }'.",
        ),
        (
            "src/Factory.vue",
            Some(2345),
            "14:71:error Argument of type 'string' is not assignable to parameter of type 'number'.",
        ),
        (
            "src/Factory.vue",
            Some(2345),
            "15:72:error Argument of type 'string' is not assignable to parameter of type 'number'.",
        ),
    ];
    // snapshot_project_diagnostics orders complete tuples by file, code and message.
    expected.sort();
    assert_eq!(diagnostics, expected);
}
