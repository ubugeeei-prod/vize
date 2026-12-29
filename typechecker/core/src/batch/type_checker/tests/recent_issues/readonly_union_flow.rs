//! Readonly wrapper unions and callback lifetime regressions.
use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn readonly_union_writeback_and_ref_callback_preserve_safety() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let app = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-union-flow/App.vue.txt"
    ));
    let child = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-union-flow/Child.vue.txt"
    ));
    let config = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/typechecker/readonly-ref-union-flow/tsconfig.json.txt"
    ));
    let mut expected = vec![
        (
            "src/App.vue".into(),
            Some(2540),
            "17:19:error Cannot assign to 'value' because it is a read-only property.".into(),
        ),
        (
            "src/App.vue".into(),
            Some(18047),
            "19:56:error 'ro' is possibly 'null'.".into(),
        ),
    ];
    expected.sort();
    for vapor in [false, true] {
        let dialect = |source: &str| {
            if vapor {
                source.replace("<script setup ", "<script setup vapor ")
            } else {
                source.to_owned()
            }
        };
        let authored = dialect(app);
        let repaired = authored
            .replace(
                "readonly(Math.random() ? ref(0) : {n:0})",
                "ref<number | {readonly n:number}>(0)",
            )
            .replace("() => ro.toUpperCase()", "() => ro?.toUpperCase() ?? ''");
        let project = create_project_case(
            "readonly-union-flow",
            &[
                ("tsconfig.json", config),
                ("src/App.vue", &repaired),
                ("src/Child.vue", &dialect(child)),
            ],
        );
        assert_eq!(
            snapshot_project_diagnostics(&project),
            Some(Vec::new()),
            "vapor={vapor}"
        );
        std::fs::write(project.join("src/App.vue"), &authored).unwrap();
        assert_eq!(
            snapshot_project_diagnostics(&project).unwrap(),
            expected,
            "vapor={vapor}"
        );
        std::fs::write(project.join("src/App.vue"), &repaired).unwrap();
        assert_eq!(
            snapshot_project_diagnostics(&project),
            Some(Vec::new()),
            "vapor={vapor}"
        );
        std::fs::remove_dir_all(project).unwrap();
    }
}
