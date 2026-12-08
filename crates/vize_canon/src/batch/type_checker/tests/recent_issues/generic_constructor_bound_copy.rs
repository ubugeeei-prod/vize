use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/generic-constructor-bound-copy/",
            $file
        ))
    };
}

/// The copy of a constructor usage's props that types its bound instance
/// reports nothing of its own: an error inside a value is reported once, where
/// vue-tsc reports it. A ref that a generic SFC destructures and narrows reads
/// its getter's type, so a generic constructor binds its type parameter to
/// that value instead of rejecting the setter's wider union.
#[test]
fn generic_constructor_bound_copy_reports_only_the_authored_values() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case(
        "generic-constructor-bound-copy",
        &[
            ("tsconfig.json", fixture!("tsconfig.json.txt")),
            ("src/components.ts", fixture!("components.ts.txt")),
            ("src/App.vue", fixture!("App.vue.txt")),
        ],
    );
    let diagnostics = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let cases: serde_json::Value = serde_json::from_str(fixture!("cases.json")).unwrap();
    let mut expected: Vec<_> = cases["cases"][0]["diagnostics"]
        .as_array()
        .unwrap()
        .iter()
        .map(|diagnostic| {
            (
                vize_carton::String::from(diagnostic["file"].as_str().unwrap()),
                Some(u32::try_from(diagnostic["code"].as_u64().unwrap()).unwrap()),
                vize_carton::cstr!(
                    "{}:{}:error {}",
                    diagnostic["line"],
                    diagnostic["column"],
                    diagnostic["message"].as_str().unwrap()
                ),
            )
        })
        .collect();
    // snapshot_project_diagnostics orders complete tuples by file, code and message.
    expected.sort();
    assert_eq!(diagnostics, expected);
}
