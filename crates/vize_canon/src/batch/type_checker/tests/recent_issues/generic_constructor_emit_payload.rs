use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

/// Emits-only generic constructors retain the props-bound payload for both
/// listener spellings and guarded calls. Known listener props take precedence;
/// wrong payload uses retain their complete authored diagnostics.
#[test]
fn generic_constructor_emit_payloads_use_bound_instances_after_listener_props() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "generic-constructor-emit-payload",
        &[
            (
                "tsconfig.json",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-emit-payload/tsconfig.json.txt"
                ),
            ),
            (
                "src/App.vue",
                include_str!(
                    "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-emit-payload/App.vue.txt"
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
                "24:42:error Argument of type 'string' is not assignable to parameter of type 'number'."
            ),
            (
                "src/App.vue",
                Some(2345),
                "25:41:error Argument of type 'string' is not assignable to parameter of type 'number'."
            ),
            (
                "src/App.vue",
                Some(2345),
                "26:42:error Argument of type 'number' is not assignable to parameter of type 'string'."
            ),
            (
                "src/App.vue",
                Some(2345),
                "27:56:error Argument of type 'number' is not assignable to parameter of type 'string'."
            ),
            (
                "src/App.vue",
                Some(2345),
                "28:50:error Argument of type 'boolean' is not assignable to parameter of type 'string'."
            ),
        ]
    );
}
