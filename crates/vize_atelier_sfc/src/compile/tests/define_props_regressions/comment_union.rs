use super::{SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc};

#[test]
fn reported_comment_does_not_split_a_props_object_at_its_union() {
    let reported = r#"<script setup lang="ts">
defineProps<{
  /** id -> name */
  k: 'a' | 'b';
}>();
</script>
<template><div/></template>"#;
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
