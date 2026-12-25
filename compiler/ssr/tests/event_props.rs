//! Regression tests for duplicate component event properties.

use vize_compiler_ssr::compile_ssr;
use vize_shared_lib::{Allocator, String};

fn compile(src: &str) -> String {
    let allocator = Allocator::new();
    let (_, errors, result) = compile_ssr(&allocator, src);
    assert!(errors.is_empty(), "Compilation errors: {errors:?}");
    result.code
}

#[test]
fn component_v_model_and_explicit_update_listener_are_merged() {
    let model_first = compile(r#"<Foo v-model="value" @update:modelValue="onUpdate" />"#);

    assert_eq!(
        model_first.matches(r#""onUpdate:modelValue":"#).count(),
        1,
        "{model_first}",
    );
    assert!(
        model_first.contains(
            r#"modelValue: _ctx.value, "onUpdate:modelValue": [$event => ((_ctx.value) = $event), _ctx.onUpdate]"#,
        ),
        "{model_first}",
    );

    let listener_first = compile(r#"<Foo @update:modelValue="onUpdate" v-model="value" />"#);
    assert_eq!(
        listener_first.matches(r#""onUpdate:modelValue":"#).count(),
        1,
        "{listener_first}",
    );
    assert!(
        listener_first.contains(
            r#""onUpdate:modelValue": [_ctx.onUpdate, $event => ((_ctx.value) = $event)], modelValue: _ctx.value"#,
        ),
        "{listener_first}",
    );
}

#[test]
fn component_modifier_handlers_share_one_runtime_event_prop() {
    let code = compile(r#"<Foo @keydown="a" @keydown.enter.prevent="b" />"#);

    assert_eq!(code.matches("onKeydown:").count(), 1, "{code}");
    assert!(code.contains("onKeydown: [_ctx.a, _ctx.b]"), "{code}");
}

#[test]
fn component_event_handlers_preserve_object_spread_boundaries() {
    let code = compile(r#"<Foo @click="before" v-bind="props" @click.stop="after" />"#);

    assert!(
        code.contains(
            r#"_mergeProps({ onClick: _ctx.before }, _normalizeProps(_guardReactiveProps(_ctx.props)), { onClick: _ctx.after })"#,
        ),
        "{code}",
    );
}

#[test]
fn component_event_handlers_preserve_dynamic_key_boundaries() {
    let code = compile(r#"<Foo @click="before" @[name]="middle" @click.stop="after" />"#);

    assert!(
        code.contains(
            r#"_mergeProps({ onClick: _ctx.before }, _normalizeProps({ [_toHandlerKey(_ctx.name) || ""]: _ctx.middle }), { onClick: _ctx.after })"#,
        ),
        "{code}",
    );
}

/// `@vue:` listeners on a component are its `onVnode*` hooks, as
/// `@vue/compiler-ssr` writes them.
#[test]
fn component_vue_lifecycle_listeners_are_vnode_hook_props() {
    assert_eq!(
        compile(r#"<Comp @vue:mounted="foo" />"#),
        "function ssrRender(_ctx, _push, _parent, _attrs) {\n  \
         _push(_ssrRenderComponent(_resolveComponent(\"Comp\"), \
         _mergeProps({ onVnodeMounted: _ctx.foo }, _attrs), null, _parent))\n}\n"
    );
    assert_eq!(
        compile(r#"<div><Comp @vue:before-update="foo" /></div>"#),
        "function ssrRender(_ctx, _push, _parent, _attrs) {\n  \
         _push(`<div${_ssrRenderAttrs(_attrs)}>`)\n  \
         _push(_ssrRenderComponent(_resolveComponent(\"Comp\"), \
         { onVnodeBeforeUpdate: _ctx.foo }, null, _parent))\n  \
         _push(`</div>`)\n}\n"
    );
}
