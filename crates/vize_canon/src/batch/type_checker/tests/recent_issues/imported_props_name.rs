use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/imported-props-name/",
            $file
        ))
    };
}

/// An import named `Props` owns that name in the SFC's module whether or not
/// it is written `import type` and whatever the macros declare: an interface
/// imported without `type`, a value import beside an unrelated `defineProps`
/// and a type the component only uses locally all keep the macro's contract
/// and are not redeclared. The diagnostics are vue-tsc 3.3.14's on the same
/// files; before, each importing SFC also reported TS2440.
#[test]
fn an_imported_props_name_is_never_redeclared_by_the_contract() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "imported-props-name",
        &[
            ("src/types.ts", fixture!("types.ts.txt")),
            ("src/PlainImport.vue", fixture!("PlainImport.vue.txt")),
            ("src/ValueImport.vue", fixture!("ValueImport.vue.txt")),
            ("src/LocalUse.vue", fixture!("LocalUse.vue.txt")),
            ("src/App.vue", fixture!("App.vue.txt")),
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
        vec![
            (
                "src/App.vue",
                Some(2322),
                "11:16:error Type 'string' is not assignable to type 'number'.",
            ),
            (
                "src/App.vue",
                Some(2322),
                "9:17:error Type 'number' is not assignable to type 'string'.",
            ),
        ]
    );
}
