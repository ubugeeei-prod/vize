//! Constant setup styles still need normalization when merged with an attribute.
#![expect(clippy::expect_used, reason = "regression setup must fail loudly")]
#![expect(
    clippy::disallowed_macros,
    reason = "the small source matrix uses format!"
)]

use oxc_ast::ast::ObjectProperty;
use oxc_ast_visit::{Visit, walk};
use oxc_parser::{ParseOptions, Parser};
use oxc_span::{GetSpan, SourceType};
use vize_atelier_core::{
    CodegenMode, CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher,
};
use vize_compiler_sfc::{
    ScriptCompileOptions, SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode,
    TemplateCompileOptions, compile_sfc_for_adapter, parse_sfc,
};

const REDUCED: &str = include_str!("fixtures/inline-constant-style-14742.input.txt");

struct Styles<'s> {
    source: &'s str,
    values: Vec<vize_shared_lib::String>,
}

impl<'a> Visit<'a> for Styles<'_> {
    fn visit_object_property(&mut self, property: &ObjectProperty<'a>) {
        if property.key.static_name().as_deref() == Some("style") {
            self.values
                .push(property.value.span().source_text(self.source).into());
        }
        walk::walk_object_property(self, property);
    }
}

// Compare every complete emitted style expression, with no substring oracle.
fn styles(code: &str) -> Vec<vize_shared_lib::String> {
    let allocator = vize_shared_lib::Allocator::default();
    let parsed = Parser::new(&allocator, code, SourceType::default().with_module(true))
        .with_options(ParseOptions {
            allow_return_outside_function: true,
            ..Default::default()
        })
        .parse();
    assert_eq!(parsed.diagnostics.len(), 0, "{:?}", parsed.diagnostics);
    let mut visitor = Styles {
        source: code,
        values: Vec::new(),
    };
    visitor.visit_program(&parsed.program);
    visitor.values
}

fn compile(source: &str, inline: bool, hoist: bool) -> vize_shared_lib::String {
    let descriptor = parse_sfc(source, SfcParseOptions::default()).expect("parse style witness");
    let result = compile_sfc_for_adapter(
        &descriptor,
        SfcCompileOptions {
            // `inline_template` selects the standalone global-runtime wrapper.
            // The adapter output enum below independently selects setup inlining.
            script: ScriptCompileOptions::default(),
            template: TemplateCompileOptions {
                compiler_options: Some(vize_compiler_vdom::DomCompilerOptions {
                    mode: CodegenMode::Module,
                    prefix_identifiers: true,
                    hoist_static: hoist,
                    ..Default::default()
                }),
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
fn bare_style_successors_preserve_every_other_historical_packet_byte() {
    for (original, successor, old, new) in [
        (
            include_str!("snapshots/compile_history__c6-bare-static-then-dynamic-219f599.snap"),
            include_str!("snapshots/compile_history__style-bare-before-binding-14742.snap"),
            r#"style: \"\",\n    style: _normalizeStyle(s)"#,
            "style: _normalizeStyle([{}, s])",
        ),
        (
            include_str!("snapshots/compile_history__c6-bare-dynamic-then-static-219f599.snap"),
            include_str!("snapshots/compile_history__style-binding-before-bare-14742.snap"),
            r#"style: _normalizeStyle(s),\n    style: \"\""#,
            "style: _normalizeStyle([s, {}])",
        ),
    ] {
        assert_eq!(original.matches(old).count(), 1);
        assert_eq!(successor.matches(new).count(), 1);
        assert_eq!(successor, original.replace(old, new));
        assert_eq!(original, successor.replace(new, old));
    }
}

#[test]
fn original_reduced_automa_witness_normalizes_both_styles_in_each_adapter() {
    for hoist in [false, true] {
        for inline in [false, true] {
            let code = compile(REDUCED, inline, hoist);
            let binding = if inline {
                "initialSize"
            } else {
                "$setup.initialSize"
            };
            assert_eq!(
                styles(&code),
                [format!(
                    r#"_normalizeStyle([{binding}, {{"resize":"both","min-width":"280px","min-height":"168px"}}])"#
                )]
            );
            #[cfg(feature = "legacy-dom-differential")]
            assert_eq!(
                code,
                vize_compiler_vdom::differential::with_legacy_lane(|| compile(
                    REDUCED, inline, hoist
                )),
                "compare complete production modules against the explicitly forced retained lane",
            );
        }
    }
}

#[test]
fn constant_style_merges_normalize_in_both_orders_and_nested_elements() {
    for (template, before, static_style) in [
        (
            r#"<textarea :style="initialSize" style="resize: both; min-width: 280px"/>"#,
            false,
            r#"{"resize":"both","min-width":"280px"}"#,
        ),
        (
            r#"<textarea style="resize: both; min-width: 280px" :style="initialSize"/>"#,
            true,
            r#"{"resize":"both","min-width":"280px"}"#,
        ),
        (
            r#"<section><textarea :style="initialSize" style="resize: both; min-width: 280px"/></section>"#,
            false,
            r#"{"resize":"both","min-width":"280px"}"#,
        ),
        (r#"<textarea style :style="initialSize"/>"#, true, "{}"),
        (r#"<textarea :style="initialSize" style/>"#, false, "{}"),
    ] {
        let source = format!(
            r#"<script setup>const initialSize = {{ width: '320px' }}</script><template>{template}</template>"#
        );
        for hoist in [false, true] {
            for inline in [false, true] {
                let code = compile(&source, inline, hoist);
                let binding = if inline {
                    "initialSize"
                } else {
                    "$setup.initialSize"
                };
                let expected = if before {
                    format!("_normalizeStyle([{static_style}, {binding}])")
                } else {
                    format!("_normalizeStyle([{binding}, {static_style}])")
                };
                assert_eq!(styles(&code), [expected]);
                #[cfg(feature = "legacy-dom-differential")]
                assert_eq!(
                    code,
                    vize_compiler_vdom::differential::with_legacy_lane(|| compile(
                        &source, inline, hoist
                    ))
                );
            }
        }
    }
    let code = compile(
        r#"<script setup>const initialSize = { width: '320px' }</script><template><textarea :style="initialSize"/></template>"#,
        true,
        false,
    );
    assert_eq!(styles(&code), ["initialSize"]);
}
