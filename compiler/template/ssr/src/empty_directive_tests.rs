//! Real parser/transform coverage of both SSR emitters' empty-value consumers.

use crate::compile::{SsrLane, compile_ssr_on_lane};
use crate::{SsrCompilerExperimentalOptions, SsrCompilerOptions};
use vize_atelier_core::options::{CustomElementMatcher, TemplateSyntaxMode};
use vize_shared_lib::{Allocator, String, cstr};

fn compile(source: &str, lane: SsrLane, is_ts: bool) -> String {
    let allocator = Allocator::new();
    let (_, errors, result) = compile_ssr_on_lane(
        &allocator,
        source,
        SsrCompilerOptions {
            is_ts,
            ..Default::default()
        },
        TemplateSyntaxMode::Standard,
        CustomElementMatcher::default(),
        SsrCompilerExperimentalOptions::default(),
        true,
        lane,
    );
    assert!(errors.is_empty(), "{source}: {errors:?}");
    assert_eq!(result.map, None);
    cstr!("{}\n{}", result.preamble, result.code)
}

#[test]
fn both_ssr_lanes_keep_empty_component_handlers_as_whole_no_value_output() {
    for lane in [SsrLane::Selected, SsrLane::LegacyOnly] {
        for is_ts in [false, true] {
            for event in ["@click", "@update:focused", "@click.stop"] {
                let baseline = compile(&cstr!("<Child {event}='' />"), lane, is_ts);
                assert!(baseline.contains(": () => {}"), "{baseline}");
                for value in ["\"\"", "''", "\" \t \""] {
                    let source = cstr!("<Child {event}={value} />");
                    assert_eq!(compile(&source, lane, is_ts), baseline, "{source}");
                }
                let active = compile(&cstr!("<Child {event}=\"save()\" />"), lane, is_ts);
                assert_ne!(active, baseline);
                assert!(active.contains("save()"), "{active}");
            }
        }
    }
}

#[test]
fn both_ssr_lanes_keep_custom_directive_value_padding_and_static_values() {
    for lane in [SsrLane::Selected, SsrLane::LegacyOnly] {
        for (directive, expected) in [
            (
                "v-masonry",
                "_ssrGetDirectiveProps(_ctx, _directive_masonry)",
            ),
            (
                "v-masonry:foo",
                "_ssrGetDirectiveProps(_ctx, _directive_masonry, void 0, \"foo\")",
            ),
            (
                "v-masonry.bar",
                "_ssrGetDirectiveProps(_ctx, _directive_masonry, void 0, void 0, { bar: true })",
            ),
            (
                "v-masonry:foo.bar",
                "_ssrGetDirectiveProps(_ctx, _directive_masonry, void 0, \"foo\", { bar: true })",
            ),
        ] {
            let baseline = compile(&cstr!("<div {directive}></div>"), lane, false);
            assert!(baseline.contains(expected), "{baseline}");
            for value in ["\"\"", "''", "\" \t \""] {
                let source = cstr!("<div {directive}={value}></div>");
                assert_eq!(compile(&source, lane, false), baseline, "{source}");
            }
            let explicit_string = compile(&cstr!("<div {directive}=\"''\"></div>"), lane, false);
            assert_ne!(explicit_string, baseline);
            assert!(
                explicit_string.contains("_directive_masonry, ''"),
                "{explicit_string}"
            );
        }
    }
}

#[test]
fn both_ssr_lanes_keep_empty_slot_parameters_as_the_whole_no_value_function() {
    for lane in [SsrLane::Selected, SsrLane::LegacyOnly] {
        for is_ts in [false, true] {
            for slot in ["#container", "v-slot:default"] {
                let baseline = compile(
                    &cstr!("<Child><template {slot}>body</template></Child>"),
                    lane,
                    is_ts,
                );
                assert!(
                    baseline.contains("_withCtx((_, _push, _parent, _scopeId) =>"),
                    "{baseline}"
                );
                for value in ["\"\"", "''", "\" \t \""] {
                    let source = cstr!("<Child><template {slot}={value}>body</template></Child>");
                    assert_eq!(compile(&source, lane, is_ts), baseline, "{source}");
                }
                let active = compile(
                    &cstr!(
                        "<Child><template {slot}=\"{{ item }}\">{{{{ item }}}}</template></Child>"
                    ),
                    lane,
                    is_ts,
                );
                assert_ne!(active, baseline);
                assert!(
                    active.contains("_withCtx(({ item }, _push, _parent, _scopeId) =>"),
                    "{active}"
                );
            }
        }
    }
}

#[test]
fn malformed_bindings_match_official_ssr_on_both_lanes() {
    use vize_atelier_core::ErrorCode;
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/compiler/malformed-bind-15183/cases.json"
    ))
    .expect("pinned Vue fixture");
    let directives: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../tests/_fixtures/differential/compiler/malformed-bind-15183/events-and-show.json"
    ))
    .expect("pinned Vue directive fixture");
    for fixture in cases["cases"]
        .as_array()
        .expect("cases")
        .iter()
        .chain(directives["cases"].as_array().expect("directive cases"))
    {
        let source = fixture["source"].as_str().expect("source");
        for lane in [SsrLane::Selected, SsrLane::LegacyOnly] {
            let allocator = Allocator::new();
            let (_, errors, _) = compile_ssr_on_lane(
                &allocator,
                source,
                SsrCompilerOptions::default(),
                TemplateSyntaxMode::Standard,
                CustomElementMatcher::default(),
                SsrCompilerExperimentalOptions::default(),
                true,
                lane,
            );
            let (direct_errors, _) = crate::compile_ssr_sfc_template(
                &allocator,
                source,
                SsrCompilerOptions::default(),
                TemplateSyntaxMode::Standard,
                CustomElementMatcher::default(),
                SsrCompilerExperimentalOptions::default(),
                crate::SsrSfcContext::new(true),
                &vize_atelier_core::CodegenOptions::default(),
                true,
            );
            for errors in [&errors, &direct_errors] {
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
                let actual: std::vec::Vec<_> = errors
                    .iter()
                    .map(|error| {
                        let loc = error.loc.as_ref().expect("diagnostic span");
                        let code = match error.code {
                            ErrorCode::VBindNoExpression => 34,
                            ErrorCode::VBindSameNameShorthand => 53,
                            ErrorCode::VOnNoExpression => 35,
                            ErrorCode::VShowNoExpression => 62,
                            other => panic!("unexpected error {other:?}"),
                        };
                        serde_json::json!({
                            "code": code,
                            "start": loc.span.start,
                            "end": loc.span.end,
                            "message": error.message.as_str(),
                        })
                    })
                    .collect();
                let mut expected = fixture["ssr"].clone();
                // Vue SSR reports missing v-show without a location. Vize
                // retains the authored span, which Vue DOM also supplies.
                for diagnostic in expected.as_array_mut().expect("SSR diagnostics") {
                    if diagnostic["code"] == 62 && diagnostic["start"].is_null() {
                        let start = source.find("v-show").expect("authored v-show");
                        diagnostic["start"] = start.into();
                        diagnostic["end"] = (start + "v-show".len()).into();
                    }
                }
                assert_eq!(serde_json::json!(actual), expected, "{source}");
            }
        }
    }
}
