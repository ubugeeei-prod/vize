//! `<style scoped>` keeps everything an at-rule block holds.
//!
//! The flat-rule scoper treated the body of every at-rule block as rules and
//! tracked one open block: `@font-face`, `@property` and `@page` came out
//! empty, and a rule after a nested at-rule block (`@layer { @media { … }
//! .title { … } }`) lost its selector and declarations. The component's
//! server module and CSS are pinned as a compiler differential input.

use vize_compiler_sfc::{
    SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
};

const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/scoped-css-at-rule-bodies/Layout.vue.txt"
);

const EXPECTED_MODULE: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/scoped-css-at-rule-bodies/module.expected.txt"
);

const EXPECTED_CSS: &str = include_str!(
    "../../../tests/_fixtures/differential/compiler/scoped-css-at-rule-bodies/style.expected.css"
);

#[test]
fn ssr_module_and_scoped_css_match_the_pinned_differential_reference() {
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
    assert_eq!(result.code.as_str(), EXPECTED_MODULE);
    assert_eq!(result.css.as_deref(), Some(EXPECTED_CSS));
}
