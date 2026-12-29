//! Several delegated listeners for one event on one element all stay bound.
//! The first owns the element's `$evt` slot; assigning it again would drop
//! that listener, so each later one joins it through `delegate`.

use super::{VaporCompilerOptions, compile_vapor};
use vize_carton::{Allocator, String};

fn compile(source: &str, davinci_retained_lane: bool) -> String {
    let allocator = Allocator::new();
    let result = compile_vapor(
        &allocator,
        source,
        VaporCompilerOptions {
            prefix_identifiers: true,
            davinci_retained_lane,
            ..Default::default()
        },
    );
    assert!(
        result.error_messages.is_empty(),
        "{:?}",
        result.error_messages
    );
    result.code
}

#[test]
fn a_second_listener_for_the_same_event_joins_the_first() {
    let source = r#"<div @click.delegate="first" @click.delegate.prevent="second"></div>"#;
    for retained in [false, true] {
        let code = compile(source, retained);
        assert_eq!(code.matches("n0.$evtclick = ").count(), 1, "{code}");
        assert!(
            code.contains("n0.$evtclick = _createInvoker(e => _ctx.first(e))"),
            "{code}"
        );
        assert!(
            code.contains(
                r#"_delegate(n0, "click", _withModifiers(e => _ctx.second(e), ["prevent"]))"#
            ),
            "{code}"
        );
        assert!(code.contains("delegate as _delegate"), "{code}");
        assert!(code.contains(r#"_delegateEvents("click")"#), "{code}");
    }
}

#[test]
fn separate_elements_and_events_keep_their_own_slots() {
    let source =
        r#"<div @click.delegate="a" @input.delegate="b"><span @click.delegate="c"></span></div>"#;
    for retained in [false, true] {
        let code = compile(source, retained);
        assert_eq!(code.matches(".$evtclick = ").count(), 2, "{code}");
        assert_eq!(code.matches(".$evtinput = ").count(), 1, "{code}");
        assert!(!code.contains("_delegate("), "{code}");
    }
}

#[test]
fn each_loop_item_assigns_its_own_first_listener() {
    let source = r#"<li v-for="item in items" @click.delegate="pick(item)" @click.delegate="log(item)"></li>"#;
    for retained in [false, true] {
        let code = compile(source, retained);
        assert_eq!(code.matches(".$evtclick = ").count(), 1, "{code}");
        assert_eq!(
            code.matches(r#"_delegate(n2, "click", "#).count(),
            1,
            "{code}"
        );
    }
}

#[test]
fn a_stop_listener_for_the_same_event_keeps_both_listeners_direct() {
    let source = r#"<div @click.delegate="first" @click.stop="second"></div>"#;
    for retained in [false, true] {
        let code = compile(source, retained);
        assert!(!code.contains("$evtclick"), "{code}");
        assert!(
            code.contains(r#"_on(n0, "click", e => _ctx.first(e))"#),
            "{code}"
        );
        assert!(
            code.contains(r#"_on(n0, "click", _withModifiers(e => _ctx.second(e), ["stop"]))"#),
            "{code}"
        );
    }
}

/// `:onClick` binds a listener (Vue's `isOn`), as `@vue/compiler-vapor`
/// 3.6.0-rc.11 emits: `setListener` in an effect, `on` once-bound. `setProp`
/// would stringify the handler into an `onClick` attribute.
#[test]
fn on_props_bind_listeners() {
    for retained in [false, true] {
        let code = compile(
            r#"<a :onClick="f" :on:MyEvent="g"/><svg :onClick="f"/><b :onclick="f"/>"#,
            retained,
        );
        assert!(
            code.contains(r#"_setListener(n0, "onClick", _ctx.f)"#),
            "{code}"
        );
        assert!(
            code.contains(r#"_setListener(n0, "on:MyEvent", _ctx.g)"#),
            "{code}"
        );
        assert!(
            code.contains(r#"_setListener(n1, "onClick", _ctx.f)"#),
            "{code}"
        );
        assert!(
            code.contains(r#"_setProp(n2, "onclick", _ctx.f)"#),
            "{code}"
        );

        let code = compile(
            r#"<i v-once :onKeyupOnceCapture="f" :onMyEvent="ok ? f : g"/>"#,
            retained,
        );
        assert!(
            code.contains(r#"_on(n0, "keyup", _ctx.f, { capture: true, once: true })"#),
            "{code}"
        );
        assert!(
            code.contains(r#"_on(n0, "my-event", _ctx.ok ? _ctx.f : _ctx.g)"#),
            "{code}"
        );
        assert!(!code.contains("setListener"), "{code}");

        let code = compile(r#"<a :onClick.attr="f" :onFocus.prop="g"/>"#, retained);
        assert!(
            code.contains(r#"_setAttr(n0, "onClick", _ctx.f)"#),
            "{code}"
        );
        assert!(
            code.contains(r#"_setDOMProp(n0, "onFocus", _ctx.g)"#),
            "{code}"
        );
    }
}

/// Beside `v-bind="obj"`, a bound listener joins the spread's sources, so the
/// runtime's `mergeProps` calls both it and `obj.onClick`, as upstream does.
#[test]
fn listener_props_merge_into_a_spread() {
    for retained in [false, true] {
        let code = compile(r#"<p v-bind="obj" :onClick="f" :id="x"/>"#, retained);
        assert!(
            code.contains(r#"_setDynamicProps(n0, [_ctx.obj, { onClick: _ctx.f, id: _ctx.x }], ["onClick","id"])"#),
            "{code}"
        );
        assert!(!code.contains("_setListener"), "{code}");
    }
}

/// A destructuring assignment in a handler or ref callback keeps the target's
/// key once the name resolves to `_ctx`, as upstream emits.
#[test]
fn destructuring_assignment_targets_keep_their_keys() {
    let expected = "import { createTemplateRefSetter as _createTemplateRefSetter, on as _on, renderEffect as _renderEffect, template as _template } from 'vue';\n\
                    const t0 = _template(\"<a></a>\")\n\
                    const t1 = _template(\"<b></b>\")\n\n\
                    export function render(_ctx) {\n  \
                    const _setRef = _createTemplateRefSetter()\n  \
                    const n0 = t0()\n  \
                    const n1 = t1()\n  \
                    _on(n0, \"click\", $event => (({ x: _ctx.x } = _ctx.y)))\n  \
                    _renderEffect(() => _setRef(n1, el => { ({ baz: _ctx.baz } = el) }))\n  \
                    return [n0, n1]\n}\n";
    for retained in [false, true] {
        let code = compile(
            r#"<a @click="({ x } = y)"/><b :ref="el => { ({ baz } = el) }"/>"#,
            retained,
        );
        assert_eq!(code, expected);
    }
}

#[test]
fn component_and_slot_listener_getters_flag_rc20_static_props() {
    for retained in [false, true] {
        let base = compile(r#"<Child @click="onClick" />"#, retained);
        assert!(!base.contains("listenerGetters"), "{base}");

        crate::with_indexed_if(true, || {
            let child = compile(r#"<Child @click="onClick" />"#, retained);
            assert!(
                child.contains("listenerGetters as _listenerGetters"),
                "{child}"
            );
            assert!(
                child.contains("[_listenerGetters]: true,\n    onClick: () => (_ctx.onClick)"),
                "{child}"
            );

            for source in [
                r#"<Child :onclick="onClick" :title="title" />"#,
                r#"<slot onClick="literal" />"#,
            ] {
                let code = compile(source, retained);
                assert!(!code.contains("listenerGetters"), "{source}: {code}");
            }

            let spread_both = compile(r#"<Child @click="a" v-bind="obj" @focus="b" />"#, retained);
            assert_eq!(
                spread_both.matches("[_listenerGetters]: true").count(),
                2,
                "{spread_both}"
            );

            let spread_trailing = compile(r#"<Child v-bind="obj" @focus="b" />"#, retained);
            assert!(
                spread_trailing.contains("{ $: [\n    () => (_ctx.obj),\n    {\n      [_listenerGetters]: true,\n      onFocus: () => (_ctx.b)\n    }\n  ] }"),
                "{spread_trailing}"
            );
            assert_eq!(
                spread_trailing.matches("[_listenerGetters]: true").count(),
                1,
                "{spread_trailing}"
            );

            let slot_events = compile(r#"<slot @click="a" @focus="b" />"#, retained);
            assert!(
                slot_events.contains("listenerGetters as _listenerGetters"),
                "{slot_events}"
            );
            assert_eq!(
                slot_events.matches("[_listenerGetters]: true").count(),
                1,
                "{slot_events}"
            );

            let slot_bound = compile(r#"<slot :onClick="onClick" />"#, retained);
            assert!(
                slot_bound.contains("[_listenerGetters]: true, onClick: () => (_ctx.onClick)"),
                "{slot_bound}"
            );
        });
    }
}
