//! The server render of a `<script setup vapor>` component whose template has
//! more than one root writes the roots as one `<!--[$-->`…`<!--]-->` range, as
//! `@vue/compiler-ssr` 3.6.0-rc.17 does in Vapor mode. Vapor hydration claims
//! only that range for a multi-root component: the fragment a virtual-DOM
//! component writes (`<!--[-->`) fails to hydrate. The SSR module is pinned
//! as a compiler differential input.

use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
};

const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/vapor-ssr-root-range/Layout.vue.txt"
);

fn compile_ssr(source: &str) -> std::string::String {
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("SFC");
    let result = compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse,
            template: TemplateCompileOptions {
                ssr: true,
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

const EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/vapor-ssr-root-range/module.expected.txt"
);

#[test]
fn ssr_module_matches_the_pinned_differential_reference() {
    assert_eq!(compile_ssr(SOURCE), EXPECTED);
}

/// The same component without `vapor` keeps its fragment and loses only the
/// `__vapor` marker.
#[test]
fn a_virtual_dom_component_keeps_its_fragment() {
    let vdom = SOURCE.replacen("<script setup vapor>", "<script setup>", 1);
    let expected =
        EXPECTED
            .replacen("<!--[$-->", "<!--[-->", 1)
            .replacen("  __vapor: true,\n", "", 1);
    assert_eq!(compile_ssr(&vdom), expected);
}
