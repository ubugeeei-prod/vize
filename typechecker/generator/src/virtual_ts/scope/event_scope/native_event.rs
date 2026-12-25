//! Read augmented Vue listener payloads only for otherwise unknown native events.
use super::event_targets::event_host_tag;
use crate::virtual_ts::{
    TextBuf, generated_names,
    helpers::{get_dom_event_type, is_known_dom_event_name},
    scope::context::ScopeGenContext,
};
use vize_carton::{String, cstr};
use vize_semantic::{EventHandlerScopeData, Scope};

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
    let key = handler_key(data.event_name.as_str());
    let (Ok(tag), Ok(key)) = (
        serde_json::to_string(tag),
        serde_json::to_string(key.as_str()),
    ) else {
        return fallback;
    };
    // A missing Vue 3 authority retains the native fallback. The suppression
    // belongs only to this generated import, never to an authored handler.
    vize_shared_lib::emit_ts!(
        ts,
        "{indent}// @ts-ignore TS2694/TS2307: older or absent Vue NativeElements keeps the native event fallback.\n{indent}type {attrs} = import('vue').NativeElements;\n"
    );
    vize_shared_lib::emit_ts!(
        ts,
        "{indent}type {callback}<__F> = 0 extends (1 & __F) ? any : __F extends (...args: infer __A) => any ? __A extends [] ? {fallback} : __A[0] : never;\n{indent}type {argument}<__F> = __F extends readonly (infer __H)[] ? {callback}<__H> : {callback}<__F>;\n"
    );
    vize_shared_lib::emit_ts!(
        ts,
        "{indent}type {lookup}<__M, __T, __K> = [0] extends [1 & __M] ? {fallback} : __T extends keyof __M ? __K extends keyof __M[__T] ? [{argument}<__M[__T][__K]>] extends [never] ? {fallback} : {argument}<__M[__T][__K]> : {fallback} : {fallback};\n"
    );
    cstr!("{lookup}<{attrs}, {tag}, {key}>")
}

/// Vue's `toHandlerKey(camelize(name))`. Its `capitalize` uppercases the first
/// UTF-16 unit with JavaScript `toUpperCase`, so `évent` maps to `onÉvent`
/// while a leading astral character (a lone surrogate there) stays unchanged.
fn handler_key(event_name: &str) -> String {
    let camelized = camelize_native_event(event_name);
    let mut chars = camelized.chars();
    let Some(first) = chars.next() else {
        return String::default();
    };
    let mut key = String::with_capacity(camelized.len() + 2);
    key.push_str("on");
    if first.len_utf16() == 1 {
        first.to_uppercase().for_each(|c| key.push(c));
    } else {
        key.push(first);
    }
    key.push_str(chars.as_str());
    key
}

fn camelize_native_event(name: &str) -> String {
    let mut result = String::with_capacity(name.len());
    let mut chars = name.chars().peekable();
    while let Some(character) = chars.next() {
        // JavaScript's /-(\w)/g matches only an ASCII word character.
        if character == '-'
            && chars
                .peek()
                .is_some_and(|next| next.is_ascii_alphanumeric() || *next == '_')
            && let Some(next) = chars.next()
        {
            result.push(next.to_ascii_uppercase());
        } else {
            result.push(character);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::handler_key;

    #[test]
    fn handler_key_matches_vue_capitalization() {
        assert_eq!(handler_key("").as_str(), "");
        assert_eq!(handler_key("panel-change").as_str(), "onPanelChange");
        assert_eq!(handler_key("panelChange").as_str(), "onPanelChange");
        assert_eq!(handler_key("\u{e9}vent").as_str(), "on\u{c9}vent");
        assert_eq!(handler_key("\u{1d4b6}x").as_str(), "on\u{1d4b6}x");
        assert_eq!(handler_key("ßignal").as_str(), "onSSignal");
        assert_eq!(handler_key("𐐨vent").as_str(), "on𐐨vent");
        assert_eq!(handler_key("panel-évent").as_str(), "onPanel-évent");
        assert_eq!(handler_key("panel--change").as_str(), "onPanel-Change");
        assert_eq!(handler_key("panel-_value").as_str(), "onPanel_value");
    }
}
