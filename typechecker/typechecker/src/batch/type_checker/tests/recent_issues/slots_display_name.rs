use super::super::{BatchTypeChecker, resolve_test_tsgo_binary};
use super::real_vue::create_project_case;
use crate::batch::TypeChecker;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/slots-display-name/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 4] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/Card.vue", fixture!("Card.vue.txt")),
    ("src/Panel.vue", fixture!("Panel.vue.txt")),
    ("src/App.vue", fixture!("App.vue.txt")),
];

/// A component's slots contract prints under the name the component exports
/// it as, `Slots`, never the generated `$Slots`. A component whose own source
/// spells `Slots` (`Panel.vue` imports Vue's) names it after its file instead.
/// Codes and positions are TypeScript's own.
#[test]
fn slots_print_under_their_public_name() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // The checker reports canonical paths; compare against the same root.
    let root = vize_carton::path::canonicalize_non_verbatim(&create_project_case(
        "slots-display-name",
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
