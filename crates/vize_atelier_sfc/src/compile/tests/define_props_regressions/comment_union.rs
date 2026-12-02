use super::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};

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
        let descriptor = parse_sfc(&source, SfcParseOptions::default()).expect("reported SFC");
        let result = compile_sfc(&descriptor, SfcCompileOptions::default()).expect("compile props");
        assert!(
            result.code.contains("k: { type: String, required: true }"),
            "{}",
            result.code
        );
    }
}

#[test]
fn literal_punctuation_does_not_split_a_props_object() {
    for value in ["'>' | ')'", "'a|b' | 'c&d'", "'/* > */' | '// )'"] {
        let source = format!("<script setup lang=\"ts\">defineProps<{{ k: {value} }}>();</script>");
        let descriptor = parse_sfc(&source, SfcParseOptions::default()).expect("parse literal");
        let result =
            compile_sfc(&descriptor, SfcCompileOptions::default()).expect("compile literal");
        assert!(
            result.code.contains("k: { type: String, required: true }"),
            "{}",
            result.code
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
    let descriptor = parse_sfc(source, SfcParseOptions::default()).expect("nested template type");
    let result =
        compile_sfc(&descriptor, SfcCompileOptions::default()).expect("compile both props");
    for prop in ["k", "extra"] {
        assert!(
            result
                .code
                .contains(&format!("{prop}: {{ type: String, required: true }}")),
            "{}",
            result.code
        );
    }
}
