use super::compile_sfc_for_embedding;
use crate::{SfcCompileOptions, parse_sfc};

#[test]
fn embedding_compile_adds_scoped_metadata_outside_the_component_object() {
    let source = r#"<script setup>
const message = 'hello'
</script>
<template><p>{{ message }}</p></template>
<style scoped>p { color: red; }</style>
"#;
    let mut parse_options = crate::SfcParseOptions::default();
    parse_options.filename = "src/Embedded.vue".into();

    let descriptor = parse_sfc(source, parse_options).expect("parse embedded SFC");
    let result = compile_sfc_for_embedding(&descriptor, SfcCompileOptions::default())
        .expect("compile embedded SFC");

    assert!(crate::is_plain_javascript(&result.code));
    assert!(result.has_scoped_style);
    assert!(result.exports_component);
    let scope_id = result.scope_id.expect("scoped compile has a scope id");
    assert_eq!(
        scope_id,
        crate::generate_bundler_scope_id("src/Embedded.vue", None, false, Some(source)),
        "scope id must come from the descriptor filename rather than anonymous.vue"
    );
    insta::assert_snapshot!(result.code.as_str());
    insta::assert_snapshot!(result.css.as_deref().expect("scoped SFC emits CSS"));
}

#[test]
fn embedding_compile_wraps_a_template_only_render_export() {
    let source = "<template><p>hello</p></template>\n";
    let options = SfcCompileOptions::default();
    let descriptor = parse_sfc(source, options.parse.clone()).expect("parse template-only SFC");
    let result =
        compile_sfc_for_embedding(&descriptor, options).expect("compile template-only SFC");

    assert!(crate::is_plain_javascript(&result.code));
    assert!(result.exports_component);
    insta::assert_snapshot!(result.code.as_str());
}

#[test]
fn embedding_compile_leaves_tsx_for_the_host_automatic_runtime_transform() {
    let source = r#"<script setup lang="tsx">
const Message = () => <p>hello</p>
</script>
<template><Message /></template>
"#;
    let options = SfcCompileOptions::default();
    let descriptor = parse_sfc(source, options.parse.clone()).expect("parse tsx SFC");
    let result = compile_sfc_for_embedding(&descriptor, options).expect("compile tsx SFC");

    assert!(result.exports_component);
    insta::assert_snapshot!(result.code.as_str());
    let lowered = crate::transform_tsx_to_automatic_js(&result.code, "@example/plugin-ui");
    assert!(
        crate::is_plain_javascript(&lowered),
        "automatic-runtime TSX transform did not produce plain JavaScript:\n{lowered}"
    );
    insta::assert_snapshot!(lowered.as_str());
}
