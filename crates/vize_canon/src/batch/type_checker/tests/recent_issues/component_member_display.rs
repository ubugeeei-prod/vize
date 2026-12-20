use super::super::{BatchTypeChecker, resolve_test_tsgo_binary};
use super::real_vue::create_project_case;
use crate::batch::TypeChecker;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/component-member-display/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 3] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/Child.vue", fixture!("Child.vue.txt")),
    ("src/use.ts", fixture!("use.ts.txt")),
];

/// A failed assignment to a component's instance or component value, or a
/// missing `h()` props object, names the component's type, never the literal
/// shape of a member that carries Vize's private markers. Codes and positions
/// are TypeScript's own.
#[test]
fn component_member_elaborations_name_the_component_type() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // The checker reports canonical paths; compare against the same root.
    let root = vize_carton::path::canonicalize_non_verbatim(&create_project_case(
        "component-member-display",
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

/// Vue-tsc 3.3.14 narrows only the two guarded reads. The wrong prop
/// and the unguarded tag must still report at their authored positions.
#[test]
fn guarded_component_members_keep_their_own_prop_contract() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let source = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/guarded-member-14920/App.vue.txt"
    );
    let root = create_project_case(
        "guarded-member-14920",
        &[
            ("tsconfig.json", fixture!("tsconfig.json.txt")),
            ("src/App.vue", source),
        ],
    );
    let root = vize_carton::path::canonicalize_non_verbatim(&root);
    let mut checker = BatchTypeChecker::new(&root).unwrap();
    checker.scan_project().unwrap();
    let result = checker.check_project().unwrap();
    let mut observed = result
        .diagnostics
        .iter()
        .map(|d| {
            (
                d.file.strip_prefix(&root).unwrap().to_path_buf(),
                d.line + 1,
                d.column + 1,
                d.code,
            )
        })
        .collect::<Vec<_>>();
    std::fs::remove_dir_all(&root).unwrap();
    observed.sort();
    let app = std::path::PathBuf::from("src/App.vue");
    assert_eq!(
        observed,
        [(app.clone(), 12, 51, Some(2322)), (app, 13, 14, Some(2339))],
        "{:?}",
        result.diagnostics
    );
}
