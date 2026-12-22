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
    let errors = result
        .diagnostics
        .iter()
        .filter(|diagnostic| diagnostic.severity == 1)
        .collect::<Vec<_>>();

    assert_eq!(errors.len(), 1, "{errors:#?}");
    let error = errors[0];
    // The numeric literal, not the synthetic helper or the event callback.
    assert_eq!(error.code, Some(2345), "{error:?}");
    assert_eq!(error.file, root.join("src/View.tsx"));
    assert_eq!((error.line, error.column), (0, 30));
    drop(checker);
    let _ = std::fs::remove_dir_all(root);
}
