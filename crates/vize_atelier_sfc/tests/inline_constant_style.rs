//! #14742: constant setup styles still need normalization when merged with an attribute.
#![expect(clippy::expect_used, reason = "regression setup must fail loudly")]
#![expect(
    clippy::disallowed_macros,
    reason = "the small source matrix uses format!"
)]

use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};
use vize_atelier_sfc::{
    ScriptCompileOptions, SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode,
    compile_sfc_for_adapter, parse_sfc,
};

const REDUCED: &str = include_str!("fixtures/inline-constant-style-14742.vue");

fn compile(source: &str, inline: bool) -> vize_l0::String {
    let descriptor = parse_sfc(source, SfcParseOptions::default()).expect("parse style witness");
    let result = compile_sfc_for_adapter(
        &descriptor,
        SfcCompileOptions {
            script: ScriptCompileOptions {
                inline_template: inline,
                ..Default::default()
            },
            ..Default::default()
        },
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        CodegenOptions::default(),
        if inline {
            SfcScriptOutputMode::InlineTemplate
        } else {
            SfcScriptOutputMode::SeparateTemplate
        },
    )
    .expect("compile style witness");
    assert!(result.errors.is_empty(), "{:?}", result.errors);
    assert!(result.warnings.is_empty(), "{:?}", result.warnings);
    result.code
}

#[test]
fn original_reduced_automa_witness_normalizes_both_styles_in_each_adapter() {
    for inline in [false, true] {
        let code = compile(REDUCED, inline);
        assert!(code.contains("style: _normalizeStyle(["), "{code}");
        assert!(code.contains("\"min-width\":\"280px\""), "{code}");
        assert!(code.contains("\"min-height\":\"168px\""), "{code}");
        #[cfg(feature = "legacy-dom-differential")]
        assert_eq!(
            code,
            vize_atelier_dom::differential::with_legacy_lane(|| compile(REDUCED, inline)),
            "compare complete production modules against the explicitly forced retained lane",
        );
    }
}

#[test]
fn constant_style_merges_normalize_in_both_orders_and_nested_elements() {
    for template in [
        r#"<textarea :style="initialSize" style="resize: both; min-width: 280px"/>"#,
        r#"<textarea style="resize: both; min-width: 280px" :style="initialSize"/>"#,
        r#"<section><textarea :style="initialSize" style="resize: both; min-width: 280px"/></section>"#,
        r#"<textarea style :style="initialSize"/>"#,
        r#"<textarea :style="initialSize" style/>"#,
    ] {
        let source = format!(
            r#"<script setup>const initialSize = {{ width: '320px' }}</script><template>{template}</template>"#
        );
        for inline in [false, true] {
            let code = compile(&source, inline);
            assert!(code.contains("style: _normalizeStyle(["), "{code}");
            #[cfg(feature = "legacy-dom-differential")]
            assert_eq!(
                code,
                vize_atelier_dom::differential::with_legacy_lane(|| compile(&source, inline))
            );
        }
    }
    let code = compile(
        r#"<script setup>const initialSize = { width: '320px' }</script><template><textarea :style="initialSize"/></template>"#,
        true,
    );
    assert!(code.contains("style: initialSize"), "{code}");
    assert!(
        !code.contains("normalizeStyle"),
        "a lone constant must keep its existing output: {code}"
    );
}
