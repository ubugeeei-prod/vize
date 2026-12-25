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

#[test]
fn intrinsic_jsx_props_resolve_the_vue_instance_of_each_module() {
    use super::super::{create_project_case_without_node_modules, write_test_vue_stub};
    use crate::batch::runtime_deps::VUE_RUNTIME_DOM_STUB_TYPES;

    let Some(corsa) = resolve_test_tsgo_binary() else {
        return;
    };
    let src = r#"export const valid = <p owner={42} onLocal={(event) => event.value.toFixed()} />;
export const invalid = <p owner="wrong" />;"#;
    let root = create_project_case_without_node_modules(
        "intrinsic-jsx-local-vue-15056",
        &[("packages/app/src/View.tsx", src)],
    );
    for (location, version, owner) in [
        ("node_modules", "3.4.0", "string"),
        ("packages/app/node_modules", "3.5.0", "number"),
    ] {
        let modules = root.join(location);
        write_test_vue_stub(&modules).unwrap();
        std::fs::write(
            modules.join("vue/package.json"),
            format!(r#"{{"name":"vue","version":"{version}","types":"index.d.ts"}}"#),
        )
        .unwrap();
        let dom = VUE_RUNTIME_DOM_STUB_TYPES.replace(
            "export type NativeElements = Record<string, Record<string, unknown>>;",
            &format!("export interface NativeElements {{ p: {{ owner?: {owner}; onLocal?: (event: {{ value: {owner} }}) => void }} }}"),
        );
        std::fs::write(modules.join("@vue/runtime-dom/index.d.ts"), dom).unwrap();
    }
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
        .map(|error| (&error.file, error.line, error.code))
        .collect::<Vec<_>>();
    assert_eq!(
        errors,
        vec![(&root.join("packages/app/src/View.tsx"), 1, Some(2345))],
        "{:#?}",
        result.diagnostics
    );
    drop(checker);
    std::fs::remove_dir_all(root).unwrap();
}
