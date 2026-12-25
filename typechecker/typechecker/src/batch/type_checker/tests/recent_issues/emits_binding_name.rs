use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/emits-binding-name/",
            $file
        ))
    };
}

/// A type or value the SFC binds as `Emits` is only a name. The component's
/// events are the ones its macros declare: an imported `Emits` is not
/// redeclared, a model adds its `update:` event beside an authored `Emits`,
/// an intersection keeps every member, an unrelated binding contributes
/// nothing, and a generic alias follows the instantiated type parameter.
/// The diagnostics are vue-tsc 3.3.14's on the same files.
#[test]
fn an_emits_binding_is_the_contract_only_while_define_emits_names_it() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "emits-binding-name",
        &[
            ("src/events.ts", fixture!("events.ts.txt")),
            ("src/ImportedEmits.vue", fixture!("ImportedEmits.vue.txt")),
            ("src/ModelEmits.vue", fixture!("ModelEmits.vue.txt")),
            ("src/WidenedEmits.vue", fixture!("WidenedEmits.vue.txt")),
            ("src/ValueEmits.vue", fixture!("ValueEmits.vue.txt")),
            ("src/GenericEmits.vue", fixture!("GenericEmits.vue.txt")),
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
                Some(2339),
                "13:44:error Property 'toFixed' does not exist on type 'boolean'.",
            ),
            (
                "src/App.vue",
                Some(2339),
                "15:77:error Property 'toUpperCase' does not exist on type 'number'.",
            ),
            (
                "src/App.vue",
                Some(2551),
                "14:105:error Property 'toFixed' does not exist on type 'string'. Did you mean 'fixed'?",
            ),
            (
                "src/App.vue",
                Some(2551),
                "14:56:error Property 'toFixed' does not exist on type 'string'. Did you mean 'fixed'?",
            ),
            (
                "src/App.vue",
                Some(2551),
                "15:43:error Property 'toFixed' does not exist on type 'string'. Did you mean 'fixed'?",
            ),
            (
                "src/App.vue",
                Some(2551),
                "16:39:error Property 'toFixed' does not exist on type 'string'. Did you mean 'fixed'?",
            ),
            (
                "src/App.vue",
                Some(2551),
                "17:61:error Property 'toFixed' does not exist on type '\"a\" | \"b\"'. Did you mean 'fixed'?\nProperty 'toFixed' does not exist on type '\"a\"'.",
            ),
        ]
    );
}
