//! Differential battery: both SSR emitters over the same inputs.
//!
//! Every fixture compiles once on the selected lane and once with the legacy
//! AST walker pinned. Code, preamble, source map, and diagnostics must be
//! byte-identical. Admitted fixtures must also be *emitted from the string
//! plan*, so an accidental legacy fallback cannot make the battery vacuous;
//! refused fixtures pin that the selector keeps them on the legacy lane.
#![expect(clippy::disallowed_macros, reason = "insta and fixtures use format!")]

mod component_fixtures;
mod control_fixtures;
mod fixtures;
mod scoped_dynamic;
mod slot_fixtures;
mod ssr_key_boundaries;
mod vue_align_fixtures;

use vize_atelier_core::TemplateSyntaxMode;
use vize_atelier_core::options::{BindingMetadata, BindingType, CustomElementMatcher};
use vize_shared_lib::Allocator;

use super::{SsrL4Request, SsrL4Selection, select_ssr_lane};
use crate::compile::{SsrLane, compile_ssr_on_lane};
use crate::options::{SsrCompilerExperimentalOptions, SsrCompilerOptions};

/// The option surfaces every admitted fixture runs under.
pub(super) fn option_sets() -> std::vec::Vec<(
    &'static str,
    SsrCompilerOptions,
    SsrCompilerExperimentalOptions,
)> {
    let mut metadata = BindingMetadata::default();
    for (name, kind) in [
        ("title", BindingType::Props),
        ("count", BindingType::SetupRef),
        ("state", BindingType::SetupReactiveConst),
        ("label", BindingType::Data),
        ("format", BindingType::Options),
        ("cls", BindingType::SetupMaybeRef),
    ] {
        metadata.bindings.insert(name.into(), kind);
    }
    std::vec![
        (
            "default",
            SsrCompilerOptions::default(),
            SsrCompilerExperimentalOptions::default()
        ),
        (
            "vapor",
            SsrCompilerOptions {
                vapor: true,
                ..SsrCompilerOptions::default()
            },
            SsrCompilerExperimentalOptions::default(),
        ),
        (
            "scoped+css-vars",
            SsrCompilerOptions {
                scope_id: Some("data-v-7ba5bd90".into()),
                ssr_css_vars: Some("{ \"--color\": (_ctx.color) }".into()),
                ..SsrCompilerOptions::default()
            },
            SsrCompilerExperimentalOptions::default(),
        ),
        (
            "bindings+ts",
            SsrCompilerOptions {
                binding_metadata: Some(metadata),
                is_ts: true,
                ..SsrCompilerOptions::default()
            },
            SsrCompilerExperimentalOptions::default(),
        ),
        (
            "source-map",
            SsrCompilerOptions::default(),
            SsrCompilerExperimentalOptions {
                source_map: true,
                source_map_filename: Some("Fixture.vue".into()),
                ..SsrCompilerExperimentalOptions::default()
            },
        ),
    ]
}

pub(super) fn assert_parity(
    source: &str,
    options: &SsrCompilerOptions,
    experimental: &SsrCompilerExperimentalOptions,
    context: &str,
) {
    let compile = |lane| {
        let allocator = Allocator::new();
        let (_, errors, result) = compile_ssr_on_lane(
            &allocator,
            source,
            options.clone(),
            TemplateSyntaxMode::Standard,
            CustomElementMatcher::default(),
            experimental.clone(),
            true,
            lane,
        );
        (std::format!("{errors:?}"), result)
    };
    let (legacy_errors, legacy) = compile(SsrLane::LegacyOnly);
    let (selected_errors, selected) = compile(SsrLane::Selected);
    assert_eq!(selected.code, legacy.code, "{context}: code diverged");
    assert_eq!(
        selected.preamble, legacy.preamble,
        "{context}: preamble diverged"
    );
    assert_eq!(selected.map, legacy.map, "{context}: source map diverged");
    assert_eq!(
        selected_errors, legacy_errors,
        "{context}: diagnostics diverged"
    );
}

pub(super) fn selection(
    source: &str,
    options: &SsrCompilerOptions,
    experimental: &SsrCompilerExperimentalOptions,
) -> SsrL4Selection {
    selection_in_context(
        source,
        options,
        experimental,
        crate::SsrSfcContext::new(true),
    )
}

fn selection_in_context(
    source: &str,
    options: &SsrCompilerOptions,
    experimental: &SsrCompilerExperimentalOptions,
    context: crate::SsrSfcContext,
) -> SsrL4Selection {
    let allocator = Allocator::new();
    let (root, errors, frozen) = vize_atelier_core::parser::Parser::with_options(
        &allocator,
        source,
        crate::stage_options::parser_options(options),
    )
    .parse_with_frozen_elements();
    assert!(
        !errors.iter().any(|error| !error.is_recoverable()),
        "{errors:?}"
    );
    select_ssr_lane(
        &allocator,
        source,
        &SsrL4Request {
            options,
            experimental,
            runtime_module_name: "vue",
            template_syntax: TemplateSyntaxMode::Standard,
            has_custom_elements: false,
            context,
            frozen: Some((&root, &frozen)),
        },
    )
}

#[test]
fn admitted_fixtures_emit_from_the_plan_with_legacy_byte_parity() {
    for (set, options, experimental) in option_sets() {
        for (name, source) in fixtures::ADMITTED
            .iter()
            .chain(control_fixtures::ADMITTED)
            .chain(component_fixtures::ADMITTED)
            .chain(slot_fixtures::ADMITTED)
            .chain(vue_align_fixtures::ADMITTED)
        {
            let context = std::format!("{set}/{name}: {source}");
            let selected = selection(source, &options, &experimental);
            assert!(
                matches!(selected, SsrL4Selection::Emitted(_)),
                "{context}: expected plan emission, got {selected:?}"
            );
            assert_parity(source, &options, &experimental, &context);
        }
    }
}

#[test]
fn typescript_fixtures_are_owned_only_under_is_ts() {
    for (set, options, experimental) in option_sets() {
        for (name, source) in fixtures::ADMITTED_TS {
            let context = std::format!("{set}/{name}: {source}");
            let selected = selection(source, &options, &experimental);
            let emitted = matches!(selected, SsrL4Selection::Emitted(_));
            assert_eq!(
                emitted, options.is_ts,
                "{context}: plan emission must follow is_ts, got {selected:?}"
            );
            assert_parity(source, &options, &experimental, &context);
        }
    }
}

#[test]
fn refused_fixtures_stay_on_the_legacy_lane_with_parity() {
    for (set, options, experimental) in option_sets() {
        for (name, source) in fixtures::REFUSED {
            let context = std::format!("{set}/{name}: {source}");
            let selected = selection(source, &options, &experimental);
            assert!(
                matches!(selected, SsrL4Selection::Legacy(_)),
                "{context}: expected the legacy lane, got {selected:?}"
            );
            assert_parity(source, &options, &experimental, &context);
        }
    }
}

use crate::{SsrSfcContext, compile::compile_ssr_on_lane_with_context};

fn comment_arguments(code: &str) -> std::vec::Vec<&str> {
    code.split("_createCommentVNode(")
        .skip(1)
        .map(|tail| tail.split(')').next().unwrap_or_default())
        .collect()
}

#[test]
fn conditional_vnode_metadata_matches_both_lanes_in_each_host_build() {
    let cases: &[(&str, bool, &[&str], &[&str])] = &[
        (
            "<Foo><span v-if=\"show\">yes</span></Foo>",
            false,
            &["\"v-if\", true"],
            &["\"\", true"],
        ),
        (
            "<Foo><span v-if=\"show\">yes</span><b v-else>no</b></Foo>",
            false,
            &[],
            &[],
        ),
        ("<Foo><!----></Foo>", true, &["\"\""], &["\"\""]),
        (
            "<Foo><!--authored--></Foo>",
            true,
            &["\"authored\""],
            &["\"authored\""],
        ),
    ];
    for (set, mut options, mut experimental) in option_sets() {
        experimental.source_map = true;
        experimental.source_map_filename = Some("Conditional.vue".into());
        for &(source, comments, development, production) in cases {
            options.comments = comments;
            for (is_development, expected) in [(true, development), (false, production)] {
                let context = SsrSfcContext::new(true).with_development(is_development);
                let selected = selection_in_context(source, &options, &experimental, context);
                // Authored-comment preservation is an existing legacy option.
                // Conditional metadata must still exercise actual native emission.
                if comments {
                    assert!(matches!(
                        selected,
                        SsrL4Selection::Legacy(super::LegacyReason::Options)
                    ));
                } else {
                    assert!(matches!(selected, SsrL4Selection::Emitted(_)));
                }
                let compile = |lane| {
                    let allocator = Allocator::new();
                    let (_, errors, result) = compile_ssr_on_lane_with_context(
                        &allocator,
                        source,
                        options.clone(),
                        TemplateSyntaxMode::Standard,
                        CustomElementMatcher::default(),
                        experimental.clone(),
                        context,
                        lane,
                    );
                    assert!(errors.is_empty(), "{set}/{source}: {errors:?}");
                    result
                };
                let native = compile(SsrLane::Selected);
                let retained = compile(SsrLane::LegacyOnly);
                assert_eq!(native.code, retained.code, "{set}/{source}");
                assert_eq!(native.preamble, retained.preamble, "{set}/{source}");
                assert_eq!(native.map, retained.map, "{set}/{source}");
                assert!(native.map.is_some());
                assert_eq!(comment_arguments(&native.code), expected, "{set}/{source}");
            }
        }
    }
}

#[test]
fn typed_v_for_aliases_are_scoped_on_both_lanes() {
    let typed =
        r#"<ul><li v-for="(row: Row, index: number) in rows">{{ row }} {{ index }}</li></ul>"#;
    let plain = r#"<ul><li v-for="(row, index) in rows">{{ row }} {{ index }}</li></ul>"#;
    let options = SsrCompilerOptions {
        is_ts: true,
        ..SsrCompilerOptions::default()
    };
    let experimental = SsrCompilerExperimentalOptions::default();
    assert_parity(typed, &options, &experimental, "typed v-for aliases");
    let compile = |source, lane| {
        let allocator = Allocator::new();
        let (_, errors, result) = compile_ssr_on_lane(
            &allocator,
            source,
            options.clone(),
            TemplateSyntaxMode::Standard,
            CustomElementMatcher::default(),
            experimental.clone(),
            true,
            lane,
        );
        assert!(errors.is_empty(), "{errors:?}");
        result
    };
    // Independent public 0.680.0 untyped control: type annotations change
    // neither callback scope nor the complete renderer and helper imports.
    let expected_code = concat!(
        "function ssrRender(_ctx, _push, _parent, _attrs) {\n",
        "  _push(`<ul${_ssrRenderAttrs(_attrs)}>`)\n",
        "  _push(`<!--[-->`)\n",
        "  _ssrRenderList(_ctx.rows, (row, index) => {\n",
        "    _push(`<li>${_ssrInterpolate(row)} ${_ssrInterpolate(index)}</li>`)\n",
        "  })\n",
        "  _push(`<!--]-->`)\n",
        "  _push(`</ul>`)\n",
        "}\n",
    );
    let expected_preamble = "import { ssrInterpolate as _ssrInterpolate, ssrRenderAttrs as _ssrRenderAttrs, ssrRenderList as _ssrRenderList } from \"@vue/server-renderer\"\n";
    for lane in [SsrLane::Selected, SsrLane::LegacyOnly] {
        let typed_result = compile(typed, lane);
        let plain_result = compile(plain, lane);
        assert_eq!(typed_result.code, plain_result.code, "{lane:?}");
        assert_eq!(typed_result.preamble, plain_result.preamble, "{lane:?}");
        assert_eq!(typed_result.code.as_str(), expected_code, "{lane:?}");
        assert_eq!(
            typed_result.preamble.as_str(),
            expected_preamble,
            "{lane:?}"
        );
    }
}

/// `@vue/compiler-ssr` 3.6.0-rc.17 writes a multi-root Vapor template as one
/// `<!--[$-->`…`<!--]-->` range, the one Vapor hydration claims, and writes
/// no fragment inside it. Vue prints the `$` as `\$`; this crate escapes only
/// `${`, and both spell the same string. Both emitters own the rule: the first
/// template is emitted from the plan, the second only by the legacy walker.
#[test]
fn a_multi_root_vapor_template_renders_as_one_range_on_both_lanes() {
    let cases = [
        (
            "<p>{{ first }}</p><p>second</p>",
            true,
            "<p>${_ssrInterpolate(_ctx.first)}</p><p>second</p>",
        ),
        (
            "<p>a&#10;&#32; b</p><p>second</p>",
            false,
            "<p>a b</p><p>second</p>",
        ),
    ];
    for (source, emitted, children) in cases {
        for (vapor, open) in [(false, "<!--[-->"), (true, "<!--[$-->")] {
            let options = SsrCompilerOptions {
                vapor,
                ..SsrCompilerOptions::default()
            };
            let experimental = SsrCompilerExperimentalOptions::default();
            let selected = selection(source, &options, &experimental);
            assert_eq!(
                matches!(selected, SsrL4Selection::Emitted(_)),
                emitted,
                "{source}: {selected:?}"
            );
            let expected = std::format!(
                "function ssrRender(_ctx, _push, _parent, _attrs) {{\n  _push(`{open}{children}<!--]-->`)\n}}\n"
            );
            for lane in [SsrLane::Selected, SsrLane::LegacyOnly] {
                let allocator = Allocator::new();
                let (_, errors, result) = compile_ssr_on_lane(
                    &allocator,
                    source,
                    options.clone(),
                    TemplateSyntaxMode::Standard,
                    CustomElementMatcher::default(),
                    experimental.clone(),
                    true,
                    lane,
                );
                assert!(errors.is_empty(), "{source}: {errors:?}");
                assert_eq!(result.code.as_str(), expected, "vapor={vapor} {lane:?}");
            }
        }
    }
}
