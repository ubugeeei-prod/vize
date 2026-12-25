//! SVG pre whitespace is shared with the Vapor namespace runtime test.
//! Its complete SSR module remains pinned independently of the client fix.

use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
};

#[test]
fn svg_pre_keeps_its_complete_ssr_module() {
    let source = include_str!(
        "../../../tests/_fixtures/differential/compiler/vapor-svg-pre-element/Layout.vue.txt"
    );
    let expected = include_str!(
        "../../../tests/_fixtures/differential/compiler/vapor-svg-pre-element/module.expected.txt"
    );
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("reported SFC");
    let result = compile_sfc(
        &descriptor,
        SfcCompileOptions {
            parse,
            vapor: true,
            template: TemplateCompileOptions {
                ssr: true,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .expect("compile reported SFC");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    assert_eq!(result.code.as_str(), expected);
}
