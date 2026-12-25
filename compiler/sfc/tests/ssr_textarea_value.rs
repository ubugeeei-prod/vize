//! `<textarea :value>` and `<textarea value="…">` render their value as the
//! element's text content on the server, as `@vue/compiler-ssr` does. Vize
//! printed a `value` attribute and an empty body, so the server HTML showed
//! an empty textarea. The server module is pinned as a compiler differential
//! input.

use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
};

const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/ssr-textarea-value/Layout.vue.txt"
);

const EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/ssr-textarea-value/module.expected.txt"
);

#[test]
fn ssr_module_matches_the_pinned_differential_reference() {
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
                ssr: true,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .expect("compile SFC");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    assert_eq!(result.code.as_str(), EXPECTED);
}
