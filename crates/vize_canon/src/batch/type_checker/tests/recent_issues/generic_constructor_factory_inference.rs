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

#[test]
fn constructor_callback_copies_have_only_narrow_inert_value_ownership() {
    const CALLBACK: &str = "value => value.toUpperCase()";
    const CALL: &str =
        "// @ts-ignore Inference-only constructor argument; canonical props own diagnostics.";
    let source = vize_carton::cstr!(
        "<script setup lang=\"ts\">\ndeclare const NativeChild: new<T>(props: {{ value: T; format: (value: T) => T }}) => {{ $props: typeof props; $emit: (event: 'fooBar', value: T) => void }};\nconst takeString = (value: string) => value; const café = 'é'; void café;\n</script>\n<template><NativeChild :value=\"'one'\" :format=\"{CALLBACK}\" @fooBar=\"takeString($event)\" /></template>"
    );
    let output = crate::batch::generate_vue_content_mapper_transform(
        std::path::Path::new("App.vue"),
        &source,
    )
    .unwrap();
    assert_eq!(output.diagnostics, []);
    let original = source.find(CALLBACK).unwrap();
    let calls: Vec<_> = output
        .text
        .match_indices(CALL)
        .map(|(start, _)| start)
        .collect();
    assert_eq!(
        calls.len(),
        2,
        "one event copy and one canonical callback copy"
    );
    let directives = &output.diagnostic_directives.as_ref().unwrap().directives;
    for call in calls {
        let start = call + output.text[call..].find(CALLBACK).unwrap();
        let expected = [
            original,
            CALLBACK.len(),
            start,
            start + CALLBACK.len(),
            0,
            0,
        ];
        assert!(
            directives.iter().any(|directive| directive.0 == expected),
            "missing exact inert callback value: {expected:?}; {output:#?}"
        );
    }
    // Keep exactly one complete, unsuppressed verbatim authored callback.
    let callbacks: Vec<_> = output
        .mappings
        .iter()
        .filter_map(|span| {
            let [start, length, authored, authored_length, kind, _] = span.0;
            (authored == original && authored_length == CALLBACK.len() && kind == 0).then(|| {
                (
                    output.text.get(start..start + length),
                    authored,
                    authored_length,
                    directives.iter().any(|directive| {
                        directive.0[4] == 0
                            && directive.0[2] <= start
                            && start + length <= directive.0[3]
                    }),
                )
            })
        })
        .collect();
    assert_eq!(
        callbacks,
        vec![(Some(CALLBACK), original, CALLBACK.len(), false)],
        "the canonical callback retains its complete authored mapping"
    );
}

#[test]
fn annotated_callback_cannot_choose_away_its_authored_diagnostic() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    // The independently pinned stock SFC also rejects this usage. Its value
    // error and our canonical callback error have different authored owners.
    const SOURCE: &str = r#"<script setup lang="ts">
declare const C: new<T>(props:{value:T;format:(value:T)=>T})=>{$props:typeof props;$emit:(event:'fooBar',value:T)=>void};
</script>
<template>
  <C value="text" :format="(value:number)=>value" @fooBar="() => {}" />
</template>
"#;
    for config in [
        include_str!(
            "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/tsconfig.false.json.txt"
        ),
        include_str!(
            "../../../../../../../tests/_fixtures/differential/typechecker/generic-constructor-factory-inference/tsconfig.true.json.txt"
        ),
    ] {
        let root = create_project_case(
            "annotated-constructor-callback-owner",
            &[("tsconfig.json", config), ("src/Annotated.vue", SOURCE)],
        );
        let actual = snapshot_project_diagnostics(&root).unwrap();
        std::fs::remove_dir_all(root).unwrap();
        assert_eq!(
            actual,
            vec![(
                vize_carton::String::from("src/Annotated.vue"),
                Some(2322),
                vize_carton::String::from(
                    "5:20:error Type '(value: number) => number' is not assignable to type '(value: unknown) => unknown'.\n  Types of parameters 'value' and 'value' are incompatible.\n    Type 'unknown' is not assignable to type 'number'.",
                ),
            )],
        );
    }
}
