use super::super::{BatchTypeChecker, resolve_test_tsgo_binary};
use super::real_vue::create_project_case;
use crate::batch::TypeChecker;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/component-display-names/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 7] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/MyDialog.vue", fixture!("MyDialog.vue.txt")),
    ("src/ItemList.vue", fixture!("ItemList.vue.txt")),
    ("src/Panel.vue", fixture!("Panel.vue.txt")),
    ("src/Parent.vue", fixture!("Parent.vue.txt")),
    ("src/usage.ts", fixture!("usage.ts.txt")),
    ("src/Clean.vue", fixture!("Clean.vue.txt")),
];

/// A component's instance and its component value print under names taken
/// from its file (`MyDialog.vue` → `MyDialogInstance`, a generic
/// `ItemList.vue` → `ItemListComponent`), never a generated alias or the
/// generated members behind it. A name the component's own source already
/// spells (`Panel.vue` exports `PanelInstance`) is left to it. Codes and
/// positions are TypeScript's own.
#[test]
fn component_types_print_under_their_file_names() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // The checker reports canonical paths; compare against the same root.
    let root = vize_carton::path::canonicalize_non_verbatim(&create_project_case(
        "component-display-names",
        &FILES,
    ));
    let mut checker = BatchTypeChecker::new(&root).unwrap();
    checker.scan_project().unwrap();
    let result = checker.check_project().unwrap();
    let mut observed: Vec<_> = result
        .diagnostics
        .iter()
        .map(|diagnostic| {
            (
                diagnostic.file.strip_prefix(&root).unwrap().to_path_buf(),
                diagnostic.line + 1,
                diagnostic.column + 1,
                diagnostic.code,
                diagnostic.message.clone(),
            )
        })
        .collect();
    std::fs::remove_dir_all(&root).unwrap();
    observed.sort();
    let cases: serde_json::Value = serde_json::from_str(fixture!("cases.json")).unwrap();
    let expected: Vec<_> = cases["diagnostics"]
        .as_array()
        .unwrap()
        .iter()
        .map(|diagnostic| {
            (
                std::path::PathBuf::from(diagnostic["file"].as_str().unwrap()),
                u32::try_from(diagnostic["line"].as_u64().unwrap()).unwrap(),
                u32::try_from(diagnostic["column"].as_u64().unwrap()).unwrap(),
                Some(u32::try_from(diagnostic["code"].as_u64().unwrap()).unwrap()),
                vize_carton::String::from(diagnostic["message"].as_str().unwrap()),
            )
        })
        .collect();
    assert_eq!(observed, expected);
}
