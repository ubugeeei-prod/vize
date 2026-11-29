//! Complete owned listener packets; the immutable Stock15 oracle is separate.

use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

#[test]
fn generic_constructor_factories_preserve_complete_vue_diagnostics() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/cases.json"
    )).unwrap();
    let stock: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/stock-vue-tsc-cases.json"
    )).unwrap();
    assert_eq!(
        stock["cases"]
            .as_array()
            .unwrap()
            .iter()
            .map(|case| case["diagnostics"].as_array().unwrap().len())
            .collect::<Vec<_>>(),
        [15, 15]
    );
    assert_eq!(
        cases["cases"]
            .as_array()
            .unwrap()
            .iter()
            .map(|case| case["diagnostics"].as_array().unwrap().len())
            .collect::<Vec<_>>(),
        [13, 13]
    );
    for (index, config) in [
        include_str!("../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/tsconfig.false.json.txt"),
        include_str!("../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/tsconfig.true.json.txt"),
    ].into_iter().enumerate() {
        let root = create_project_case("generic-constructor-factory-inference", &[
            ("tsconfig.json", config),
            ("stock-vue-tsc-cases.json", include_str!("../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/stock-vue-tsc-cases.json")),
            ("src/Callback.vue", include_str!("../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/Callback.vue.txt")),
            ("src/Multiline.vue", include_str!("../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/Multiline.vue.txt")),
            ("src/Intersection.vue", include_str!("../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/Intersection.vue.txt")),
            ("src/Literal.vue", include_str!("../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/Literal.vue.txt")),
            ("src/PropsFirst.vue", include_str!("../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/PropsFirst.vue.txt")),
        ]);
        let actual = snapshot_project_diagnostics(&root).unwrap();
        std::fs::remove_dir_all(root).unwrap();
        let mut expected: Vec<_> = cases["cases"][index]["diagnostics"].as_array().unwrap().iter().map(|diagnostic| {
            (
                vize_carton::String::from(diagnostic["file"].as_str().unwrap()),
                Some(u32::try_from(diagnostic["code"].as_u64().unwrap()).unwrap()),
                vize_carton::cstr!("{}:{}:error {}", diagnostic["line"], diagnostic["column"], diagnostic["message"].as_str().unwrap()),
            )
        }).collect();
        expected.sort();
        assert_eq!(actual, expected, "exact optional mode {index}");
    }
}
