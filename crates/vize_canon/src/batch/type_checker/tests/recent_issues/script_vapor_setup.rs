//! `<script vapor>` without `setup` is the setup block, as `@vue/language-core`
//! reads it: its bindings and props reach the template, a normal `<script>`
//! beside it still exports, and `generic` types its props.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/script-vapor-setup/",
            $file
        ))
    };
}

/// vue-tsc 3.3.14 reports exactly these four diagnostics, at these positions,
/// with these messages, for the same project (listed in snapshot order).
#[test]
fn script_vapor_is_checked_as_script_setup() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "script-vapor-setup",
        &[
            ("tsconfig.json", fixture!("tsconfig.json.txt")),
            ("src/Counter.vue", fixture!("Counter.vue.txt")),
            ("src/Generic.vue", fixture!("Generic.vue.txt")),
            ("src/App.vue", fixture!("App.vue.txt")),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root);
    let _ = std::fs::remove_dir_all(&root);
    assert_eq!(
        diagnostics.expect("type-check script vapor project"),
        vec![
            (
                "src/App.vue".into(),
                Some(2322),
                "10:13:error Type 'number' is not assignable to type 'string'.".into(),
            ),
            (
                "src/App.vue".into(),
                Some(2322),
                "8:12:error Type 'string' is not assignable to type 'number'.".into(),
            ),
            (
                "src/Counter.vue".into(),
                Some(2339),
                "14:47:error Property 'toUpperCase' does not exist on type 'number'.".into(),
            ),
            (
                "src/Generic.vue".into(),
                Some(2551),
                "6:39:error Property 'toFixed' does not exist on type 'T'. Did you mean 'fixed'?"
                    .into(),
            ),
        ]
    );
}
