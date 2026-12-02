use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/generic-component-defaulted-function-props/",
            $file
        ))
    };
}

/// A function prop of a generic component infers the component's type
/// parameter from an argument whose own type parameter has a default, as
/// vue-tsc's single props-object call does: `useThings<TData = Paged>` binds
/// `TRow` to `Paged`'s items, so `NoInfer` columns check against its keys.
/// The diagnostics are vue-tsc 3.3.14's on the same files.
#[test]
fn generic_component_infers_from_a_defaulted_function_prop() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "generic-component-defaulted-function-props",
        &[
            ("src/things.ts", fixture!("things.ts.txt")),
            ("src/components/List.vue", fixture!("List.vue.txt")),
            ("src/pages/index.vue", fixture!("index.vue.txt")),
            ("src/pages/Controls.vue", fixture!("Controls.vue.txt")),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).expect("native diagnostics");
    std::fs::remove_dir_all(root).unwrap();
    let diagnostics: Vec<_> = diagnostics
        .iter()
        .map(|(file, code, message)| (file.as_str(), *code, message.as_str()))
        .collect();
    assert_eq!(
        diagnostics,
        vec![(
            "src/pages/Controls.vue",
            Some(2322),
            "8:45:error Type '\"missing\"' is not assignable to type '\"id\" | \"name\"'.",
        )]
    );
}
