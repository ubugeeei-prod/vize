use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

/// An overloaded constructor whose last signature is generic is constructed
/// with the bound props, as vue-tsc's `new Component({ ... })` does. Its
/// payloads then come from the instantiated `$props` listener, then the
/// instantiated `$emit`, for both listener spellings, under `v-if` and beside
/// callback props, while a
/// lone generic or a non-generic constructor keeps its own inference. The
/// diagnostics are vue-tsc 3.3.14's on the same files.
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
                "src/Callbacks.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-model-payload/Callbacks.vue.txt"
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
                "31:61:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/App.vue",
                Some(2345),
                "32:84:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/App.vue",
                Some(2345),
                "33:55:error Argument of type 'number' is not assignable to parameter of type 'string[]'.",
            ),
            (
                "src/App.vue",
                Some(2345),
                "35:65:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "35:61:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "36:88:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "37:85:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "38:106:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "39:110:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "40:78:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "41:102:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "42:118:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "43:103:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Callbacks.vue",
                Some(2345),
                "44:70:error Argument of type 'string[]' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "31:38:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "31:68:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "32:62:error Argument of type 'number' is not assignable to parameter of type 'string'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "33:47:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "34:45:error Argument of type 'boolean' is not assignable to parameter of type 'string'.",
            ),
            (
                "src/Emits.vue",
                Some(2345),
                "35:68:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
        ]
    );
}
