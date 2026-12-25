use super::super::{BatchTypeChecker, resolve_test_tsgo_binary};
use super::real_vue::create_project_case;
use crate::batch::{BatchTypeCheckerOptions, TypeChecker};
use crate::virtual_ts::VirtualTsOptions;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/strict-template-context-names/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 3] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/App.vue", fixture!("App.vue.txt")),
    ("src/usage.ts", fixture!("usage.ts.txt")),
];

/// A name a strict template cannot resolve is missing on the component
/// instance, the wording a non-strict template gets, never on the generated
/// strict context. A missing property of an authored type in script keeps
/// TypeScript's wording. Codes and positions are TypeScript's own.
#[test]
fn strict_template_names_are_missing_on_the_component_instance() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // The checker reports canonical paths; compare against the same root.
    let root = vize_carton::path::canonicalize_non_verbatim(&create_project_case(
        "strict-template-context-names",
        &FILES,
    ));
    let options = BatchTypeCheckerOptions {
        tsconfig_path: Some(root.join("tsconfig.json")),
        virtual_ts_options: VirtualTsOptions {
            strict_instance_globals: true,
            ..Default::default()
        },
    };
    let mut checker = BatchTypeChecker::with_options(&root, options).unwrap();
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
