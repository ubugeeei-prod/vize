//! Every native element in an SSR slot must interpolate the renderer's
//! `_scopeId`, otherwise the child's :slotted selectors cannot match it.

use vize_compiler_ssr::{SsrCompilerOptions, compile_ssr_with_options};
use vize_shared_lib::{Allocator, String};

fn pushes(source: &str, options: SsrCompilerOptions) -> Vec<String> {
    #[cfg(feature = "legacy-differential")]
    {
        let pair = vize_compiler_ssr::differential::compare_ssr_lanes(
            source,
            &options,
            &Default::default(),
        );
        assert_eq!(
            pair.lane, "s4",
            "the native string plan must own this witness"
        );
        assert_eq!(pair.selected.errors.len(), 0);
        assert_eq!(pair.legacy.errors.len(), 0);
        assert_eq!(pair.selected.result.code, pair.legacy.result.code);
        assert_eq!(pair.selected.result.preamble, pair.legacy.result.preamble);
        assert_eq!(pair.selected.result.map, pair.legacy.result.map);
    }
    let allocator = Allocator::new();
    let (_, errors, result) = compile_ssr_with_options(&allocator, source, options);
    assert_eq!(errors.len(), 0);
    result
        .code
        .lines()
        .map(str::trim)
        .filter(|line| line.strip_prefix("_push(`").is_some())
        .map(String::from)
        .collect()
}

#[test]
fn slot_scope_reaches_static_dynamic_nested_and_void_elements() {
    let source = include_str!(
        "../../../../tests/_fixtures/differential/compiler/ssr-slot-native-scope/Layout.vue.txt"
    );
    let descriptor = vize_compiler_sfc::parse_sfc(source, Default::default())
        .expect("parse original slotted-element SFC");
    let template = descriptor.template.expect("authored template");
    assert_eq!(
        pushes(&template.content, Default::default()),
        [
            r#"_push(`<section${_scopeId}><i class="item"${_scopeId}>slotted</i><b${_ssrRenderAttr("title", _ctx.msg)}${_scopeId}>x</b><img src="x"${_scopeId}></section>`)"#
        ]
    );
}

#[test]
fn slot_scope_reaches_conditional_and_repeated_elements() {
    assert_eq!(
        pushes(
            r#"<Child><p v-if="ok">yes</p><p v-else>no</p><i v-for="n in items">{{n}}</i></Child>"#,
            Default::default()
        ),
        [
            r#"_push(`<p${_scopeId}>yes</p>`)"#,
            r#"_push(`<p${_scopeId}>no</p>`)"#,
            "_push(`<!--[-->`)",
            r#"_push(`<i${_scopeId}>${_ssrInterpolate(n)}</i>`)"#,
            "_push(`<!--]-->`)",
        ]
    );
}

#[test]
fn slot_scope_follows_the_authors_own_scope_attribute() {
    assert_eq!(
        pushes(
            r#"<Child><i class="item">slotted</i></Child>"#,
            SsrCompilerOptions {
                scope_id: Some("data-v-parent".into()),
                ..Default::default()
            }
        ),
        [r#"_push(`<i class="item" data-v-parent${_scopeId}>slotted</i>`)"#]
    );
}

#[test]
fn leaving_a_slot_function_restores_ordinary_element_output() {
    assert_eq!(
        pushes(
            "<section><Child><i>slot</i></Child><p>outside</p></section>",
            Default::default()
        ),
        [
            "_push(`<section${_ssrRenderAttrs(_attrs)}>`)",
            r#"_push(`<i${_scopeId}>slot</i>`)"#,
            "_push(`<p>outside</p></section>`)",
        ]
    );
}

#[test]
fn the_original_sfc_matches_the_reviewed_complete_ssr_module() {
    use vize_compiler_sfc::{
        SfcCompileOptions, SfcParseOptions, TemplateCompileOptions, compile_sfc, parse_sfc,
    };
    let source = include_str!(
        "../../../../tests/_fixtures/differential/compiler/ssr-slot-native-scope/Layout.vue.txt"
    );
    let expected = include_str!(
        "../../../../tests/_fixtures/differential/compiler/ssr-slot-native-scope/module.expected.txt"
    );
    let parse = SfcParseOptions {
        filename: "Layout.vue".into(),
        ..Default::default()
    };
    let descriptor = parse_sfc(source, parse.clone()).expect("parse original slotted source");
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
    .expect("compile original slotted source");
    assert_eq!(result.errors.len(), 0);
    assert_eq!(result.warnings.len(), 0);
    assert_eq!(result.code.as_str(), expected);
}
