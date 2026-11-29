use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

/// An unmarked generic constructor, alone or in an intersection, is
/// constructed with the bound props, as vue-tsc's `new Component({ ... })`
/// does. Its payloads then come from the instantiated `$props` listener, then
/// the instantiated `$emit`, for both listener spellings and under `v-if`,
/// while a non-generic constructor keeps its declared payload. The diagnostics
/// are vue-tsc 3.3.14's on the same files.
#[test]
fn generic_constructor_listeners_read_the_props_bound_instance() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "generic-constructor-model-payload",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-model-payload/tsconfig.json.txt"
                ),
            ),
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-model-payload/App.vue.txt"
                ),
            ),
            (
                "src/Emits.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-model-payload/Emits.vue.txt"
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
    assert_eq!(
        diagnostics,
        vec![
            (
                "src/App.vue",
                Some(2345),
                "32:61:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/App.vue",
                Some(2345),
                "33:84:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/App.vue",
                Some(2345),
                "34:60:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/App.vue",
                Some(2345),
                "35:55:error Argument of type 'number' is not assignable to parameter of type 'string[]'.",
            ),
            (
                "src/App.vue",
                Some(2345),
                "37:65:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "31:37:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "31:67:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "32:62:error Argument of type 'number' is not assignable to parameter of type 'string'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "33:46:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "34:46:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "35:44:error Argument of type 'boolean' is not assignable to parameter of type 'string'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "36:67:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
        ]
    );
}
