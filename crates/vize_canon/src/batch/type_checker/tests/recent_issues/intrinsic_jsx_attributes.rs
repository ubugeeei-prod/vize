use super::super::{BatchTypeChecker, resolve_test_tsgo_binary};
use super::real_vue::create_project_case;
use crate::batch::TypeChecker;

#[test]
fn intrinsic_jsx_attributes_use_vue_props_and_contextual_event_types() {
    let Some(corsa) = resolve_test_tsgo_binary() else {
        return;
    };
    let root = create_project_case(
        "intrinsic-jsx-attributes-15056",
        &[
            (
                "tsconfig.json",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/intrinsic-jsx-attributes-15056/tsconfig.json.txt"
                )),
            ),
            (
                "src/View.tsx",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/intrinsic-jsx-attributes-15056/src/View.tsx.txt"
                )),
            ),
            (
                "src/Guard.tsx",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/intrinsic-jsx-attributes-15056/src/Guard.tsx.txt"
                )),
            ),
            (
                "src/Other.jsx",
                include_str!(concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/../../tests/_fixtures/differential/typechecker/intrinsic-jsx-attributes-15056/src/Other.jsx.txt"
                )),
            ),
        ],
    );
    let mut checker =
        BatchTypeChecker::with_options_and_corsa_path(&root, Default::default(), Some(&corsa))
            .unwrap();
    checker.enable_jsx_typecheck();
    checker.scan_project().unwrap();
    let result = checker.check_project().unwrap();
    let mut errors = result
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.severity == 1)
        .collect::<Vec<_>>();

    errors.sort_by(|left, right| (&left.file, left.line).cmp(&(&right.file, right.line)));
    let actual = errors
        .iter()
        .map(|error| (&error.file, error.line, error.column, error.code))
        .collect::<Vec<_>>();
    // Only invalid values (including a narrowed number) are rejected.
    assert_eq!(
        actual,
        vec![
            (&root.join("src/Guard.tsx"), 9, 21, Some(2345)),
            (&root.join("src/Guard.tsx"), 30, 66, Some(2345)),
            (&root.join("src/Guard.tsx"), 38, 36, Some(2345)),
            (&root.join("src/View.tsx"), 0, 30, Some(2345)),
        ],
        "{errors:#?}",
    );
    drop(checker);
    let _ = std::fs::remove_dir_all(root);
}
