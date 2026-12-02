use super::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};

fn compile_fixture(source: &str) -> crate::types::SfcCompileResult {
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("reported SFC");
    let result = compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse,
            ..Default::default()
        },
    )
    .expect("compile props");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    result
}

#[test]
fn reported_comment_does_not_split_a_props_object_at_its_union() {
    let reported = include_str!(
        "../../../../../../tests/_fixtures/differential/compiler/comment-union-props-14312/Layout.vue.txt"
    );
    for comment in [
        "/** id -> name */",
        "// a -) b",
        "/** a > b */",
        "/** a (b) */",
        "/** a < b */",
        "/** plain */",
        "/** | & } ] > ) */",
    ] {
        let source = reported.replace("/** id -> name */", comment);
        assert_eq!(
            compile_fixture(&source).code.as_str(),
            include_str!(
                "../../../../../../tests/_fixtures/differential/compiler/comment-union-props-14312/dom.expected.txt"
            )
        );
    }
}

#[test]
fn literal_punctuation_does_not_split_a_props_object() {
    for value in ["'>' | ')'", "'a|b' | 'c&d'", "'/* > */' | '// )'"] {
        let source = format!("<script setup lang=\"ts\">defineProps<{{ k: {value} }}>();</script>");
        assert_eq!(
            compile_fixture(&source).code.as_str(),
            include_str!(
                "../../../../../../tests/_fixtures/differential/compiler/comment-union-props-14312/literal.expected.txt"
            )
        );
    }
}

#[test]
fn nested_template_literal_type_keeps_every_runtime_prop() {
    let source = r#"<script setup lang="ts">
defineProps<{
  k: `[${`]`}` | 'other'
  extra: string
}>()
</script>
<template><div/></template>"#;
    assert_eq!(
        compile_fixture(source).code.as_str(),
        include_str!(
            "../../../../../../tests/_fixtures/differential/compiler/comment-union-props-14312/nested-template.expected.txt"
        )
    );
}
