//! A `value` on `<textarea>` is its text content on the server.
//!
//! `@vue/compiler-ssr` 3.5.45 moves `:value` into the element's content
//! (`_ssrInterpolate`) and prints a static `value` as escaped text, dropping
//! the attribute either way; the authored children are not rendered. Both
//! lanes printed a `value` attribute and an empty (or the authored) body, so
//! the server HTML showed no text and hydration saw a mismatch.

#![cfg(feature = "legacy-differential")]

use vize_compiler_ssr::differential::compare_ssr_lanes;
use vize_compiler_ssr::{SsrCompilerExperimentalOptions, SsrCompilerOptions};

const CASES: &[(&str, &str)] = &[
    (
        r#"<div><textarea :value="text"></textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea>${_ssrInterpolate(_ctx.text)}</textarea></div>"#,
    ),
    (
        r#"<div><textarea :value="text" class="c" rows="3">ignored</textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea class="c" rows="3">${_ssrInterpolate(_ctx.text)}</textarea></div>"#,
    ),
    (
        r#"<div><textarea :value.prop="text"></textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea>${_ssrInterpolate(_ctx.text)}</textarea></div>"#,
    ),
    (
        r#"<div><textarea value="a &amp; <b>"></textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea>a &amp; &lt;b&gt;</textarea></div>"#,
    ),
    (
        r#"<div><textarea value="x">{{ y }}</textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea>x</textarea></div>"#,
    ),
    (
        r#"<div><textarea :value="a" value="b"></textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea>b</textarea></div>"#,
    ),
    (
        // A valueless `value` is an ordinary boolean-style attribute.
        r#"<div><textarea value></textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea value></textarea></div>"#,
    ),
    (
        r#"<div><textarea :value="text" v-show="ok"></textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea${((_ctx.ok) ? "" : " style=\"display: none;\"")}>${_ssrInterpolate(_ctx.text)}</textarea></div>"#,
    ),
    (
        r#"<div><textarea v-model="text"></textarea></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><textarea>${_ssrInterpolate(_ctx.text)}</textarea></div>"#,
    ),
    (
        // Only `<textarea>` owns `value` as content.
        r#"<div><input :value="text"><option :value="text" value="x"></option></div>"#,
        r#"<div${_ssrRenderAttrs(_attrs)}><input${_ssrRenderAttr("value", _ctx.text)}><option${_ssrRenderAttr("value", _ctx.text)} value="x"></option></div>"#,
    ),
];

#[test]
fn textarea_value_renders_as_content_on_both_lanes() {
    let options = SsrCompilerOptions::default();
    let experimental = SsrCompilerExperimentalOptions::default();
    for (source, markup) in CASES {
        let expected = vize_shared_lib::cstr!(
            "function ssrRender(_ctx, _push, _parent, _attrs) {{\n  _push(`{markup}`)\n}}\n"
        );
        let lanes = compare_ssr_lanes(source, &options, &experimental);
        assert_eq!(lanes.lane, "s4", "{source}");
        assert!(
            lanes.selected.errors.is_empty(),
            "{source}: {:?}",
            lanes.selected.errors
        );
        assert!(
            lanes.legacy.errors.is_empty(),
            "{source}: {:?}",
            lanes.legacy.errors
        );
        assert_eq!(
            [
                lanes.selected.result.code.as_str(),
                lanes.legacy.result.code.as_str()
            ],
            [expected.as_str(), expected.as_str()],
            "{source}"
        );
    }
}
