use super::super::{BatchTypeChecker, resolve_test_tsgo_binary};
use super::real_vue::create_project_case;
use crate::batch::TypeChecker;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/authored-listener-types/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 3] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/Child.vue", fixture!("Child.vue.txt")),
    ("src/Parent.vue", fixture!("Parent.vue.txt")),
];

/// A Vue 2.7 listener that does not accept the emitted payload names the
/// listener by its own signature, never by a generated alias. The matching
/// listener stays clean.
#[test]
fn legacy_listener_mismatches_print_the_listener_signature() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let root = create_project_case("authored-listener-types", &FILES);
    let mut checker = BatchTypeChecker::new(&root).unwrap();
    checker.enable_legacy_vue2();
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
