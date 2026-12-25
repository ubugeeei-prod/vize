//! A `v-for` item root keeps its runtime directives through `compile_sfc`.
//!
//! The sole element under `<template v-for>` lost `v-show`, native `v-model`
//! and custom directives on the client, and a constant-range loop item lost
//! NEED_PATCH, so its directives never updated. The client module and the
//! server module of one component are pinned; the server module is the
//! compiler differential input.

use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
};

const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/v-for-item-directives/Layout.vue.txt"
);

const EXPECTED_DOM: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/v-for-item-directives/dom.expected.txt"
);

const EXPECTED_SSR: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/v-for-item-directives/module.expected.txt"
);

#[test]
fn client_and_ssr_modules_match_the_pinned_references() {
    for (ssr, expected) in [(false, EXPECTED_DOM), (true, EXPECTED_SSR)] {
        let parse = SfcParseOptions {
            filename: "Layout.vue".into(),
            ..Default::default()
        };
        let descriptor = parse_sfc(SOURCE, parse.clone()).expect("SFC");
        let result = compile_sfc(
            &descriptor,
            SfcCompileOptions {
                parse,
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
        assert_eq!(result.code.as_str(), expected, "ssr: {ssr}");
    }
}
