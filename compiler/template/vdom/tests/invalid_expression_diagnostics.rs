//! Diagnostics for template expressions that fail to parse.
//!
//! The official compiler (`@vue/compiler-core` with `prefixIdentifiers`)
//! reports `X_INVALID_EXPRESSION` ("Error parsing JavaScript expression: …")
//! when a template expression cannot be parsed. Vize previously passed the
//! raw content through with no diagnostic (#1394). These tests pin the new
//! behavior: exactly one diagnostic per invalid expression, carrying the
//! expression's source span, and no diagnostics (or output changes) for
//! valid expressions.
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    clippy::disallowed_methods,
    clippy::expect_used,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "tests assert by panicking; insta and fixtures use format!; fixtures use std strings"
)]

use vize_atelier_core::{CompilerError, ErrorCode};
use vize_compiler_vdom::{DomCompilerOptions, compile_template_with_options};
use vize_shared_lib::Allocator;

fn analyzed_options() -> DomCompilerOptions {
    DomCompilerOptions {
        // The analyzed (SFC) lane always prefixes identifiers; this is
        // the mode where vue-core parses expressions and reports errors.
        prefix_identifiers: true,
        ..DomCompilerOptions::default()
    }
}

fn compile(source: &str) -> (Vec<CompilerError>, String) {
    let allocator = Allocator::new();
    let (_, errors, result) = compile_template_with_options(&allocator, source, analyzed_options());
    (errors, result.code.to_string())
}

fn assert_single_invalid_expression(source: &str, expression: &str) {
    let (errors, _) = compile(source);
    assert_eq!(
        errors.len(),
        1,
        "expected exactly one diagnostic for {source:?}, got {errors:?}"
    );
    let error = &errors[0];
    assert_eq!(error.code, ErrorCode::InvalidExpression, "in {source:?}");
    assert!(
        error
            .message
            .starts_with("Error parsing JavaScript expression: "),
        "unexpected message {:?}",
        error.message
    );

    let loc = error
        .loc
        .as_ref()
        .unwrap_or_else(|| panic!("diagnostic for {source:?} should carry a span"));
    assert_eq!(
        loc.span.slice(source),
        expression,
        "span text mismatch in {source:?}"
    );
    let expected_offset = source
        .find(expression)
        .expect("expression must appear in template") as u32;
    assert_eq!(
        loc.span.start, expected_offset,
        "span start offset mismatch in {source:?}"
    );
    assert_eq!(
        loc.span.end,
        expected_offset + expression.len() as u32,
        "span end offset mismatch in {source:?}"
    );
}

#[test]
fn invalid_interpolation_expression_reports_diagnostic() {
    assert_single_invalid_expression("<div>{{ foo( }}</div>", "foo(");
}

#[test]
fn invalid_v_if_expression_reports_diagnostic() {
    assert_single_invalid_expression(r#"<div v-if="foo(">x</div>"#, "foo(");
}

#[test]
fn invalid_v_for_source_reports_diagnostic() {
    assert_single_invalid_expression(r#"<div v-for="item in items((">x</div>"#, "items((");
}

#[test]
fn invalid_event_handler_reports_diagnostic() {
    assert_single_invalid_expression(r#"<button @click="count +">x</button>"#, "count +");
}

#[test]
fn valid_expressions_compile_without_diagnostics() {
    let templates = [
        "<div>{{ foo() }}</div>",
        r#"<div v-if="ok && items.length">x</div>"#,
        r#"<div v-for="(item, i) in items">{{ item }}</div>"#,
        r#"<button @click="count++">x</button>"#,
        // Multi-statement handler: parses as a program, not an expression.
        r#"<button @click="a++; b++">x</button>"#,
        // Reserved words are valid bindings via the simple-identifier path.
        "<div>{{ class }}</div>",
    ];
    for template in templates {
        let (errors, code) = compile(template);
        assert!(
            errors.is_empty(),
            "expected no diagnostics for {template:?}, got {errors:?}"
        );
        assert!(!code.is_empty(), "expected render code for {template:?}");
    }
}

#[test]
fn success_path_output_is_unchanged() {
    // The diagnostic path only runs on parse failure; a valid template must
    // produce byte-identical output with zero collected errors.
    let allocator = Allocator::new();
    let source = r#"<div v-if="show" v-for="item in list" @click="go(item)">{{ item.name }}</div>"#;
    let (_, errors, result) = compile_template_with_options(&allocator, source, analyzed_options());
    assert!(errors.is_empty(), "unexpected diagnostics: {errors:?}");
    insta::assert_snapshot!(result.code.as_str());
}

#[test]
fn malformed_bindings_match_official_messages_and_spans() {
    let fixtures: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/compiler/malformed-bind-15183/cases.json"
    ))
    .expect("pinned Vue fixture");
    let directives: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/compiler/malformed-bind-15183/events-and-show.json"
    ))
    .expect("pinned Vue directive fixture");
    for fixture in fixtures["cases"]
        .as_array()
        .expect("cases")
        .iter()
        .chain(directives["cases"].as_array().expect("directive cases"))
    {
        let source = fixture["source"].as_str().expect("source");
        let (errors, _) = compile(source);
        let allocator = Allocator::new();
        use vize_atelier_core::options::{
            CodegenOptions, CustomElementMatcher, TemplateSyntaxMode,
        };
        let (sfc_errors, _) = vize_compiler_vdom::compile_sfc_template_with_custom_elements_and_template_syntax_and_hoisted_scope_id_with_sections_and_codegen_options(
            &allocator,
            source,
            analyzed_options(),
            TemplateSyntaxMode::Standard,
            None,
            CustomElementMatcher::default(),
            CodegenOptions::default(),
        );
        for errors in [&errors, &sfc_errors] {
            if fixture["knownVizeExpressionError"].is_object() {
                // This independently reproduced baseline parser error is
                // outside missing-bind validation. Preserve the exact
                // diagnostic, not just an absence of the new error.
                assert_eq!(errors.len(), 1, "{source}: {errors:?}");
                let error = &errors[0];
                assert_eq!(error.code, ErrorCode::InvalidExpression);
                let loc = error.loc.as_ref().expect("diagnostic span");
                assert_eq!(
                    serde_json::json!({
                        "start": loc.span.start,
                        "end": loc.span.end,
                        "message": error.message.as_str(),
                    }),
                    fixture["knownVizeExpressionError"],
                    "{source}",
                );
                continue;
            }
            let actual: Vec<_> = errors
                .iter()
                .map(|error| {
                    let loc = error.loc.as_ref().expect("diagnostic span");
                    // Vize's established numeric codes differ from Vue's, but
                    // these are the corresponding public diagnostic kinds.
                    let code = match error.code {
                        ErrorCode::VBindNoExpression => 34,
                        ErrorCode::VBindSameNameShorthand => 53,
                        ErrorCode::VOnNoExpression => 35,
                        ErrorCode::VShowNoExpression => 62,
                        other => panic!("unexpected error {other:?} for {source}: {error:?}"),
                    };
                    serde_json::json!({
                        "code": code,
                        "start": loc.span.start,
                        "end": loc.span.end,
                        "message": error.message.as_str(),
                    })
                })
                .collect();
            assert_eq!(serde_json::json!(actual), fixture["dom"], "{source}");
        }
    }
}

#[cfg(feature = "legacy")]
#[test]
fn vue2_empty_special_attribute_compatibility_is_dialect_specific() {
    use vize_shared_lib::config::VueVersion;
    let fixture: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/compiler/malformed-bind-15183/vue2-class-style.json"
    ))
    .expect("pinned Vue 2 fixture");
    for dialect in [VueVersion::V2, VueVersion::V2_7, VueVersion::V3] {
        let legacy = matches!(dialect, VueVersion::V2 | VueVersion::V2_7);
        for case in fixture["cases"].as_array().expect("cases") {
            let source = case["source"].as_str().expect("source");
            let legacy_valid = case["errors"].as_array().expect("errors").is_empty();
            // Vue 3 consumes the slot/component selectors even when modified.
            let modern_valid = matches!(
                source,
                r#"<component :is.prop=""></component>"#
                    | r#"<div><slot :name.prop=""/></div>"#
                    | r#"<div><slot :name=""/></div>"#
                    | r#"<component :is=""></component>"#
            );
            let expected_valid = if legacy { legacy_valid } else { modern_valid };
            let allocator = Allocator::new();
            let opts = DomCompilerOptions {
                dialect,
                ..analyzed_options()
            };
            let (_, errors, result) =
                compile_template_with_options(&allocator, source, opts.clone());
            if legacy && legacy_valid {
                assert!(!result.code.is_empty(), "{source}");
            }
            #[cfg(feature = "legacy-differential")]
            {
                let (_, retained_errors, retained_result) =
                    vize_compiler_vdom::compile_template_legacy_with_options(
                        &allocator, source, opts,
                    );
                assert_eq!(
                    format!("{errors:?}"),
                    format!("{retained_errors:?}"),
                    "{source}"
                );
                if legacy && legacy_valid {
                    match source {
                        // The empty slot-name projection already differs between
                        // lanes; pin that pre-existing output without claiming parity.
                        r#"<div><slot :name=""/></div>"# => {
                            assert_eq!(
                                result.code,
                                "function render(_ctx, _cache, $props, $setup, $data, $options) {\n  return (_openBlock(), _createElementBlock(\"div\", null, [\n    _renderSlot(_ctx.$slots, _ctx.name)\n  ]))\n}"
                            );
                            assert_eq!(
                                retained_result.code,
                                "function render(_ctx, _cache, $props, $setup, $data, $options) {\n  return (_openBlock(), _createElementBlock(\"div\", null, [\n    _renderSlot(_ctx.$slots, )\n  ]))\n}"
                            );
                        }
                        _ => assert_eq!(result.code, retained_result.code, "{source}"),
                    }
                }
            }
            assert_eq!(
                errors.is_empty(),
                expected_valid,
                "{dialect:?}: {source}: {errors:?}"
            );
            if !expected_valid {
                // Vue 2 sync rewrite reports the existing invalid-expression
                // diagnostic before generic binding validation.
                let expected = if legacy && source.contains(".sync") {
                    ErrorCode::InvalidExpression
                } else {
                    ErrorCode::VBindNoExpression
                };
                assert!(
                    errors.iter().any(|error| error.code == expected),
                    "{dialect:?}: {source}: {errors:?}"
                );
            }
        }
    }
}

#[cfg(feature = "legacy")]
#[test]
fn vue1_empty_bind_getters_do_not_acquire_modern_missing_value_diagnostics() {
    use vize_shared_lib::config::VueVersion;
    let fixture: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/compiler/malformed-bind-15183/vue1-empty-bind.json"
    ))
    .expect("pinned Vue 1 fixture");
    for dialect in [VueVersion::V1, VueVersion::V0_10, VueVersion::V0_11] {
        for case in fixture["cases"].as_array().expect("cases") {
            let name = case["name"].as_str().expect("name");
            let value = case["value"].as_str().expect("value");
            let source = if case["authoredValue"].as_bool() == Some(false) {
                format!("<div {name}></div>")
            } else {
                format!("<div {name}=\"{value}\"></div>")
            };
            let allocator = Allocator::new();
            let opts = DomCompilerOptions {
                dialect,
                ..analyzed_options()
            };
            let (_, errors, result) =
                compile_template_with_options(&allocator, &source, opts.clone());
            assert!(
                !errors
                    .iter()
                    .any(|error| error.code == ErrorCode::VBindNoExpression),
                "{dialect:?}: {source}: {errors:?}"
            );
            assert!(!result.code.is_empty(), "{dialect:?}: {source}");
            #[cfg(feature = "legacy-differential")]
            {
                let (_, retained_errors, retained_result) =
                    vize_compiler_vdom::compile_template_legacy_with_options(
                        &allocator, &source, opts,
                    );
                assert_eq!(
                    format!("{errors:?}"),
                    format!("{retained_errors:?}"),
                    "{dialect:?}: {source}"
                );
                assert_eq!(result.code, retained_result.code, "{dialect:?}: {source}");
            }
        }
    }
}
