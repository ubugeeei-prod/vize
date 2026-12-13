//! #14788: fixed slot names on a packaged generic native function.
use super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};

macro_rules! input {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/native-function-slot-names-14788/",
            $path
        ))
    };
}

#[test]
fn fixed_slot_names_on_generic_native_exports_are_checked() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::super::real_vue::create_project_case(
        "native-function-slot-names-14788",
        &[
            ("src/calendar.d.ts", input!("calendar.d.ts.txt")),
            ("src/App.vue", input!("App.vue.txt")),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    assert_eq!(
        diagnostics.expect("native diagnostics"),
        vec![(
            "src/App.vue".into(),
            Some(2339),
            "6:22:error Property 'missingSlot' does not exist on type 'CalendarSlots'.".into(),
        )]
    );
}

#[test]
fn mapped_slot_names_follow_props_inside_their_guard() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let project = super::super::real_vue::create_project_case(
        "native-function-slot-names-14788-mapped",
        &[
            ("src/library.d.ts", input!("library.d.ts.txt")),
            ("src/App.vue", input!("Mapped.vue.txt")),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&project);
    let _ = std::fs::remove_dir_all(project);
    assert_eq!(
        diagnostics.expect("native diagnostics"),
        vec![
            (
                "src/App.vue".into(),
                Some(2339),
                "10:56:error Property 'missing' does not exist on type '{ id: number; }'.".into(),
            ),
            (
                "src/App.vue".into(),
                Some(2339),
                "11:31:error Property 'cell-missing' does not exist on type 'Slots<{ id: number; }>'.".into(),
            ),
            (
                "src/App.vue".into(),
                Some(2339),
                "12:46:error Property 'missing' does not exist on type 'Slots<{ id: number; }>'.".into(),
            ),
        ]
    );
}
