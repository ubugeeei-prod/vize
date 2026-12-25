//! `<script vapor>` without `setup` is the SFC's setup block, as
//! `@vue/compiler-sfc` and `@vue/language-core` read it: it compiles exactly as
//! the `<script setup vapor>` spelling does, beside a normal `<script>` too,
//! with `lang` and `generic`, and a second setup block is a duplicate. The SSR
//! module is pinned as a compiler differential input, and the Vapor module
//! beside it.

use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
};

const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/script-vapor-setup/Layout.vue.txt"
);

fn parse_options() -> SfcParseOptions {
    SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    }
}

fn compile(source: &str, ssr: bool) -> std::string::String {
    let descriptor = parse_sfc(source, parse_options()).expect("SFC");
    let result = compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse: parse_options(),
            template: TemplateCompileOptions {
                ssr,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .expect("compile SFC");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    result.code.as_str().to_owned()
}

/// The same component authored as `<script setup vapor>`.
fn setup_spelling(source: &str) -> std::string::String {
    source.replacen("<script vapor", "<script setup vapor", 1)
}

#[test]
fn ssr_module_matches_the_pinned_differential_reference() {
    assert_eq!(
        compile(SOURCE, true),
        include_str!(
            "../../../tests/_fixtures/differential/compiler/script-vapor-setup/module.expected.txt"
        )
    );
}

#[test]
fn vapor_module_matches_the_pinned_reference() {
    assert_eq!(
        compile(SOURCE, false),
        include_str!("fixtures/script_vapor_setup/vapor.expected.txt")
    );
}

#[test]
fn script_vapor_compiles_as_script_setup_vapor() {
    let generic = "<script vapor lang=\"ts\" generic=\"T extends string\">\n\
                   defineProps<{ item: T }>()\n</script>\n\
                   <template><p>{{ item }}</p></template>\n";
    let alone = "<script vapor lang=\"ts\">\nimport { ref } from 'vue'\n\
                 const count = ref(0)\n</script>\n\
                 <template><button @click=\"count++\">{{ count }}</button></template>\n";
    for source in [SOURCE, generic, alone] {
        for ssr in [false, true] {
            assert_eq!(
                compile(source, ssr),
                compile(&setup_spelling(source), ssr),
                "ssr={ssr}: {source}"
            );
        }
    }
}

#[test]
fn script_vapor_is_the_descriptor_setup_block() {
    let descriptor = parse_sfc(SOURCE, parse_options()).expect("SFC");
    let setup = descriptor.script_setup.as_ref().expect("setup block");
    assert!(setup.setup);
    assert_eq!(
        setup.content.as_ref(),
        "\nimport { ref } from 'vue'\n\nconst count = ref(0)\n"
    );
    let script = descriptor.script.as_ref().expect("normal script");
    assert!(!script.setup);
    assert_eq!(
        script.content.as_ref(),
        "\nexport default { name: 'Counter', inheritAttrs: false }\n"
    );
}

#[test]
fn script_vapor_beside_script_setup_is_a_duplicate_setup_block() {
    for source in [
        "<script setup>const a = 1</script>\n<script vapor>const b = 2</script>\n<template>{{ a }}</template>\n",
        "<script vapor>const b = 2</script>\n<script setup vapor>const a = 1</script>\n<template>{{ a }}</template>\n",
    ] {
        let error = parse_sfc(source, parse_options()).expect_err("duplicate setup block");
        assert_eq!(
            error.code.as_deref(),
            Some("DUPLICATE_SCRIPT_SETUP"),
            "{source}"
        );
    }
}
