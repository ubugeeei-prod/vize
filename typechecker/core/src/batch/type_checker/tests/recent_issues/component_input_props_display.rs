use super::super::{BatchTypeChecker, resolve_test_tsgo_binary};
use super::real_vue::create_project_case;
use crate::batch::TypeChecker;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/component-input-props-display/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 4] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/Alpha.vue", fixture!("Alpha.vue.txt")),
    ("src/Beta.vue", fixture!("Beta.vue.txt")),
    ("src/Parent.tsx", fixture!("Parent.tsx.txt")),
];

/// A TSX element whose props miss a required prop or set a key that is no
/// prop reports both by name, never the guard's private marker. Codes and
/// positions are TypeScript's own.
#[test]
fn component_input_checks_name_missing_and_extra_props() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // The checker reports canonical paths; compare against the same root.
    let root = vize_carton::path::canonicalize_non_verbatim(&create_project_case(
        "component-input-props-display",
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
    let mut expected: Vec<_> = cases["diagnostics"]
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
    super::component_intersections::adjust(expected.iter_mut().map(|row| &mut row.4), 2);
    assert_eq!(observed, expected);
}
