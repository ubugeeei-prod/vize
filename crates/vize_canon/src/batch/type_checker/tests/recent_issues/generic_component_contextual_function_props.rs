use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/generic-component-contextual-function-props/",
            $file
        ))
    };
}

/// A generic function whose type parameter comes from its own parameters is
/// instantiated from the component prop's contextual signature, as a bare
/// identifier is: `sortByName<T extends Named>` passed for
/// `(items: Item[], ...) => Item[]` binds `T` to `Item`, so `Item` stays the
/// rows' element type instead of collapsing to `Named`. The diagnostics are
/// vue-tsc 3.4.1's on the same files.
#[test]
fn generic_component_instantiates_a_generic_function_prop_from_its_context() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "generic-component-contextual-function-props",
        &[
            ("src/sort.ts", fixture!("sort.ts.txt")),
            ("src/DataTable.vue", fixture!("DataTable.vue.txt")),
            ("src/App.vue", fixture!("App.vue.txt")),
            ("src/Negative.vue", fixture!("Negative.vue.txt")),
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
            "src/Negative.vue",
            Some(2339),
            "11:34:error Property 'missing' does not exist on type '{ id: number; name: string; }'.",
        )]
    );
}
