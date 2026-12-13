//! Read augmented Vue listener payloads only for otherwise unknown native events.
use super::event_targets::event_host_tag;
use crate::virtual_ts::{
    TextBuf, generated_names,
    helpers::{get_dom_event_type, is_known_dom_event_name},
    scope::context::ScopeGenContext,
};
use vize_carton::{String, camelize, capitalize, cstr};
use vize_croquis::{EventHandlerScopeData, Scope};

pub(super) fn event_type(
    ts: &mut TextBuf,
    ctx: &ScopeGenContext<'_, '_>,
    scope: &Scope,
    data: &EventHandlerScopeData,
    indent: &str,
) -> String {
    let fallback = generated_names::lib(get_dom_event_type(data.event_name.as_str()));
    if ctx.legacy_vue2 || is_known_dom_event_name(data.event_name.as_str()) {
        return fallback;
    }
    let Some(tag) = event_host_tag(ctx.template_source, ctx.template_ast, scope.span.start) else {
        return fallback;
    };
    let id = scope.id.as_u32();
    let attrs = cstr!("__vize_native_attrs_{id}");
    let callback = cstr!("__vize_native_callback_{id}");
    let argument = cstr!("__vize_native_argument_{id}");
    let lookup = cstr!("__vize_native_listener_{id}");
    let key = cstr!("on{}", capitalize(&camelize(data.event_name.as_str())));
    let (Ok(tag), Ok(key)) = (
        serde_json::to_string(tag),
        serde_json::to_string(key.as_str()),
    ) else {
        return fallback;
    };
    // A missing Vue 3 authority retains the native fallback. The suppression
    // belongs only to this generated import, never to an authored handler.
    vize_l0::emit_ts!(
        ts,
        "{indent}// @ts-ignore TS2694/TS2307: older or absent Vue NativeElements keeps the native event fallback.\n{indent}type {attrs} = import('vue').NativeElements;\n"
    );
    vize_l0::emit_ts!(
        ts,
        "{indent}type {callback}<__F> = 0 extends (1 & __F) ? any : __F extends (...args: infer __A) => any ? __A extends [] ? {fallback} : __A[0] : never;\n{indent}type {argument}<__F> = __F extends readonly (infer __H)[] ? {callback}<__H> : {callback}<__F>;\n"
    );
    vize_l0::emit_ts!(
        ts,
        "{indent}type {lookup}<__M, __T, __K> = 0 extends (1 & __M) ? {fallback} : __T extends keyof __M ? __K extends keyof __M[__T] ? [{argument}<__M[__T][__K]>] extends [never] ? {fallback} : {argument}<__M[__T][__K]> : {fallback} : {fallback};\n"
    );
    cstr!("{lookup}<{attrs}, {tag}, {key}>")
}
