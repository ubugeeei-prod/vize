//! Source-owned classic callbacks; no emitter or runtime execution here.

mod fixture;
mod root_profile;
use crate::{JsxCompatMode, JsxLang, JsxOutputMode};
use fixture::{assert_same_root, children, lower, retained};
use vize_l0::Allocator;
use vize_relief::TemplateChildNode;

#[test]
fn owner_sensitive_callbacks_keep_the_original_receiver_function_and_exact_source_chunks() {
    for callback in [
        "function(value) { return <i data-index={arguments[1]}>{arguments[2].length}</i>; }",
        "function(value) { 'use strict'; return (<i>{String(this)}</i>); }",
        "function callback(value) { return <i>{callback.name}</i>; }",
        "function(value) { return <i>{new.target}</i>; }",
        "function(value) { return <i data-arrow={(() => [this, arguments[1], new.target])()}>{value}</i>; }",
        "function callback(value) { return <i data-self={(function nested() { return callback; })()}>{value}</i>; }",
        r#"function(value) { return <i title="<b/>">{arguments[1]}<b>{value}</b></i>; }"#,
        r#"function(value) { return <i title={"&amp;"}>{arguments[1]}</i>; }"#,
    ] {
        let call = vize_l0::cstr!("(getRows()).map(/* 前置 */ {callback} /* 尾 */)");
        for (tag, before, after) in [("ul", "", ""), ("Local", "<b>before</b>", "<b>after</b>")] {
            let source = vize_l0::cstr!(
                "const callback = 'outer'; const App = () => <{tag}>{before}{{{call}}}{after}</{tag}>;"
            );
            let arena = Allocator::default();
            let old = lower(
                &arena,
                &source,
                false,
                JsxCompatMode::Native,
                JsxOutputMode::Vdom,
            );
            assert!(
                children(&old)
                    .iter()
                    .any(|child| matches!(child, TemplateChildNode::For(_)))
            );
            let mut actual = lower(
                &arena,
                &source,
                true,
                JsxCompatMode::Native,
                JsxOutputMode::Vdom,
            );
            assert!(actual.diagnostics.is_empty(), "{:?}", actual.diagnostics);
            if tag == "Local" {
                assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
                assert!(actual.payload.take_root(0).unwrap().is_none());
                continue;
            }
            assert!(matches!(
                actual.payload.ensure_consumed(),
                Err(crate::native_calls::NativeCallsError::UnconsumedRoot(0))
            ));
            let mut calls = actual.payload.take_root(0).unwrap().unwrap();
            assert!(!calls.is_empty());
            assert!(matches!(
                actual.payload.take_root(0),
                Err(crate::native_calls::NativeCallsError::AlreadyTaken(0))
            ));
            assert!(actual.payload.ensure_consumed().is_ok());
            let element = retained(&actual);
            let start = source.find(call.as_str()).unwrap();
            let span = vize_l0::Span::new(start as u32, (start + call.len()) as u32);
            let prefix = source.get(start..element.loc.span.start as usize).unwrap();
            let suffix = source
                .get(element.loc.span.end as usize..start + call.len())
                .unwrap();
            let authored = source
                .get(element.loc.span.start as usize..element.loc.span.end as usize)
                .unwrap();
            assert_eq!(vize_l0::cstr!("{prefix}{authored}{suffix}"), call);
            let mut fresh = vize_atelier_core::codegen::AuthoredElementCalls::new(&source);
            assert!(fresh.attach(element, span).is_ok());
            assert!(
                calls.attach(element, span).is_err(),
                "actual box was already attached before its move"
            );
            let mut broken = crate::native_calls::CallEnvelopes::default();
            broken.attach(
                &source,
                element,
                vize_l0::Span::new(span.end + 1, span.end + 2),
            );
            assert!(matches!(
                broken.take_root(0),
                Err(crate::native_calls::NativeCallsError::UnsealedRoot)
            ));
            broken.finish_root(0);
            assert!(matches!(
                broken.take_root(0),
                Err(crate::native_calls::NativeCallsError::Envelope(_))
            ));
            assert_eq!(element.tag, "i");
            assert!(actual.roots.first().unwrap().vdom_value_children);
            assert!(
                matches!(
                    &actual.roots.first().unwrap().l2,
                    Err(crate::l2::L2Refusal::CompoundExpression)
                ),
                "shared structural L2 cannot shadow this retained Relief expression"
            );
        }
    }
}

#[test]
fn ordinary_classic_arrows_independent_owners_and_equal_spelling_shadows_keep_old_ir() {
    for callback in [
        "function(value,index) { return <i data-index={index}>{value}</i>; }",
        "function(value) { return <i data-own={(function inner() { return [this, arguments, new.target]; })()}>{value}</i>; }",
        "function callback(value) { return <i data-shadow={(callback => callback.name)({name:'shadow'})}>{value}</i>; }",
        "(value,index) => <i data-outer={arguments[0]}>{value}:{index}</i>",
    ] {
        let source = vize_l0::cstr!("const App = () => <ul>{{rows.map({callback})}}</ul>;");
        let arena = Allocator::default();
        let old = lower(
            &arena,
            &source,
            false,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        let actual = lower(
            &arena,
            &source,
            true,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert!(matches!(children(&actual), [TemplateChildNode::For(_)]));
        let actual_root = actual.roots.first().unwrap();
        let old_root = old.roots.first().unwrap();
        assert_same_root(actual_root, old_root);
        assert!(actual_root.l2.is_ok());
    }
}

#[test]
fn root_structural_and_any_nested_cache_directive_remain_on_the_old_route() {
    for returned in [
        "<i v-if={ok}>{arguments[1]}</i>",
        "<i v-else-if={ok}>{arguments[1]}</i>",
        "<i v-else>{arguments[1]}</i>",
        "<i v-for={rows}>{arguments[1]}</i>",
        "<i v-once>{arguments[1]}</i>",
        "<i v-memo={[value]}>{arguments[1]}</i>",
        "<i>{arguments[1]}<b v-once/></i>",
        "<i>{arguments[1]}<b v-memo={[value]}/></i>",
    ] {
        let source = vize_l0::cstr!(
            "const App = () => <ul>{{rows.map(function(value) {{ return {returned}; }})}}</ul>;"
        );
        let arena = Allocator::default();
        let old = lower(
            &arena,
            &source,
            false,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        let actual = lower(
            &arena,
            &source,
            true,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
        assert_eq!(actual.diagnostics, old.diagnostics);
        assert!(
            matches!(children(&actual), [TemplateChildNode::For(_)]),
            "{source}"
        );
    }
}

#[test]
fn components_fragments_slots_custom_directives_and_styles_keep_the_old_route() {
    for returned in [
        "<Local>{arguments[1]}</Local>",
        "<types.Local>{arguments[1]}</types.Local>",
        "<i>{arguments[1]}<Local/></i>",
        "<i>{arguments[1]}<><b/></></i>",
        "<i>{arguments[1]}<slot/></i>",
        "<i v-custom={value}>{arguments[1]}</i>",
        "<i>{arguments[1]}<b v-custom={value}/></i>",
        "<i v-show={value}>{arguments[1]}</i>",
        "<i v-text={value}>{arguments[1]}</i>",
        "<i v-html={value}>{arguments[1]}</i>",
        "<input v-model={value} data-index={arguments[1]}/>",
        "<i v-bind={{title:value}}>{arguments[1]}</i>",
        "<i vModel={value}>{arguments[1]}</i>",
        "<i vModels={value}>{arguments[1]}</i>",
        "<i vSlots={value}>{arguments[1]}</i>",
        "<i title={<b/>}>{arguments[1]}</i>",
        "<i title=<b/>>{arguments[1]}</i>",
        "<i {...{title:<b/>}}>{arguments[1]}</i>",
        "<i>{arguments[1]}{wrap(<b/>)}</i>",
        "<i>{arguments[1]}{...[<b/>]}</i>",
        "<i>{arguments[1]}{...children}</i>",
        "<i title=\"&amp;\">{arguments[1]}</i>",
        "<i>{arguments[1]}&amp;</i>",
        "<i>{arguments[1]}left\rright</i>",
        "<i>{arguments[1]}left\r\nright</i>",
        "<i>{arguments[1]}<style scoped>{'b{}'}</style></i>",
    ] {
        let source = vize_l0::cstr!(
            "const App = () => <ul>{{rows.map(function(value) {{ return {returned}; }})}}</ul>;"
        );
        let arena = Allocator::default();
        let old = lower(
            &arena,
            &source,
            false,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        let actual = lower(
            &arena,
            &source,
            true,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
        assert_eq!(actual.diagnostics, old.diagnostics);
        assert!(
            matches!(children(&actual), [TemplateChildNode::For(_)]),
            "{source}"
        );
    }
    for callback in [
        "function(value,index,all) { if (value) return <b/>; return <i>{all.length}</i>; }",
        "function(value,...rest) { const other = <b/>; return <i>{other}</i>; }",
    ] {
        let source = vize_l0::cstr!("const App = () => <ul>{{rows.map({callback})}}</ul>;");
        let arena = Allocator::default();
        let old = lower(
            &arena,
            &source,
            false,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        let actual = lower(
            &arena,
            &source,
            true,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert!(
            !old.diagnostics.is_empty(),
            "historical parameter-shape rejection"
        );
        assert_eq!(actual.diagnostics, old.diagnostics);
        assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
    }
    for call in [
        "rows.map(function(value = <b/>) { return <i>{arguments[1]}</i>; })",
        "(choose(<b/>)).map(function(value) { return <i>{arguments[1]}</i>; })",
    ] {
        let source = vize_l0::cstr!("const App = () => <ul>{{{call}}}</ul>;");
        let arena = Allocator::default();
        let old = lower(
            &arena,
            &source,
            false,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        let actual = lower(
            &arena,
            &source,
            true,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert_eq!(actual.diagnostics, old.diagnostics);
        assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
    }
}

#[test]
fn original_private_parameter_and_nested_bindings_cannot_shadow_canonical_helpers() {
    for callback in [
        "function _createElementVNode(value) { return <i>{_createElementVNode.name}:{arguments[1]}</i>; }",
        r"function \u005fcreateElementVNode(value) { return <i>{arguments[1]}</i>; }",
        "function callback(_Fragment) { return <i>{callback.name}:{arguments[1]}</i>; }",
        r"function callback(\u005fFragment) { return <i>{callback.name}:{arguments[1]}</i>; }",
        "function callback(value) { return <i data-local={(() => { const _toDisplayString = 'local'; return _toDisplayString; })()}>{callback.name}</i>; }",
        "function callback({_Fragment = 'local'}) { return <i>{callback.name}</i>; }",
        r"function callback({value: \u005fFragment}) { return <i>{callback.name}</i>; }",
        "function callback([_createElementVNode]) { return <i>{callback.name}</i>; }",
        "function callback(value) { return <i data-local={(function nested(_createVNode) { return _createVNode; })(value)}>{callback.name}</i>; }",
        "function callback(value) { return <i data-local={(() => { function _createVNode() {} return _createVNode; })()}>{callback.name}</i>; }",
        "function callback(value) { return <i data-local={(class _createVNode {})}>{callback.name}</i>; }",
        "function callback(value) { return <i data-local={(class Local { method(_Fragment) { return _Fragment; } })}>{callback.name}</i>; }",
        "function callback(value) { return <i data-local={(class Local { field = ((_Fragment) => _Fragment)(value); })}>{callback.name}</i>; }",
        "function callback(value) { return <i data-local={(class Local { static { let _createVNode = 1; void _createVNode; } })}>{callback.name}</i>; }",
        "function callback(value) { return <i data-local={(() => { try { throw value; } catch ({_toDisplayString}) { return _toDisplayString; } })()}>{callback.name}</i>; }",
    ] {
        let source = vize_l0::cstr!("const App = () => <ul>{{rows.map({callback})}}</ul>;");
        let arena = Allocator::default();
        let old = lower(
            &arena,
            &source,
            false,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        let actual = lower(
            &arena,
            &source,
            true,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
        assert_eq!(actual.diagnostics, old.diagnostics);
        assert!(matches!(children(&actual), [TemplateChildNode::For(_)]));
    }
    for prefix in [
        "const _createElementVNode = 1;",
        "function unrelated(_createElementVNode) { return _createElementVNode; }",
        r"const \u005fcreateElementVNode = 1;",
        r"function unrelated(\u005fcreateElementVNode) { return \u005fcreateElementVNode; }",
        "const probe = () => _createElementVNode;",
        r"const probe = () => \u005fcreateElementVNode;",
        "const probe = () => eval('typeof _createElementVNode');",
        "const probe = () => (eval)('typeof _createElementVNode');",
    ] {
        let source = vize_l0::cstr!(
            "{prefix} const App = () => <ul>{{rows.map(function(value) {{ return <li title={{this.x}}/>; }})}}</ul>; const Next = () => <ul>{{rows.map(function(value) {{ return <li title={{this.y}}/>; }})}}</ul>;"
        );
        let arena = Allocator::default();
        let old = lower(
            &arena,
            &source,
            false,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        let actual = lower(
            &arena,
            &source,
            true,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert_eq!(actual.roots.len(), 2);
        assert_eq!(actual.roots.len(), old.roots.len());
        assert_eq!(actual.diagnostics, old.diagnostics);
        for (actual, old) in actual.roots.iter().zip(&old.roots) {
            assert_same_root(actual, old);
        }
        assert!(matches!(children(&actual), [TemplateChildNode::For(_)]));
    }
    for (prefix, expect_retained) in [
        ("", true),
        (
            "function unrelated(_createVNode) { return _createVNode; } class Other { method(_Fragment) { return _Fragment; } }",
            false,
        ),
        (
            "const probe = () => globalThis.eval('typeof _createElementVNode');",
            true,
        ),
    ] {
        for value in [
            "({ _createVNode: value, label: '_Fragment' })",
            "(class Local { _createVNode() { return '_Fragment'; } })",
        ] {
            let source = vize_l0::cstr!(
                "{prefix} const App = () => <ul>{{rows.map(function callback(value) {{ return <i data-local={{{value}}}>{{callback.name}}</i>; }})}}</ul>;"
            );
            let arena = Allocator::default();
            let old = lower(
                &arena,
                &source,
                false,
                JsxCompatMode::Native,
                JsxOutputMode::Vdom,
            );
            let mut actual = lower(
                &arena,
                &source,
                true,
                JsxCompatMode::Native,
                JsxOutputMode::Vdom,
            );
            assert_eq!(actual.diagnostics, old.diagnostics);
            assert!(matches!(children(&old), [TemplateChildNode::For(_)]));
            if expect_retained {
                assert_eq!(retained(&actual).tag, "i");
                assert!(!actual.payload.take_root(0).unwrap().unwrap().is_empty());
            } else {
                assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
                assert!(matches!(children(&actual), [TemplateChildNode::For(_)]));
                assert!(actual.payload.take_root(0).unwrap().is_none());
            }
        }
    }
}

#[test]
fn neutral_babel_and_vapor_private_callers_do_not_acquire_the_new_child() {
    let source =
        "const App = () => <ul>{rows.map(function(value) { return <i>{arguments[1]}</i>; })}</ul>;";
    let arena = Allocator::default();
    let neutral = crate::lower_source(&arena, arena.as_oxc(), source, JsxLang::Jsx);
    assert!(matches!(children(&neutral), [TemplateChildNode::For(_)]));
    let ordinary = lower(
        &arena,
        source,
        false,
        JsxCompatMode::Native,
        JsxOutputMode::Vdom,
    );
    let syntax =
        crate::lower_source_with_lint_syntax_for_vdom(&arena, arena.as_oxc(), source, JsxLang::Jsx);
    assert_same_root(
        syntax.roots().next().unwrap().lowered(),
        ordinary.roots.first().unwrap(),
    );
    let plain = crate::lower_source_with_options(
        &arena,
        arena.as_oxc(),
        source,
        JsxLang::Jsx,
        crate::LoweringOptions {
            babel: crate::lower::BabelLoweringOptions {
                vdom_lane: true,
                retain_classic_map_callbacks: true,
                ..Default::default()
            },
            ..Default::default()
        },
    )
    .0;
    assert_same_root(
        plain.roots.first().unwrap(),
        ordinary.roots.first().unwrap(),
    );
    for (compat, mode) in [
        (JsxCompatMode::Babel, JsxOutputMode::Vdom),
        (JsxCompatMode::Native, JsxOutputMode::Vapor),
    ] {
        let old = lower(&arena, source, false, compat, mode);
        let actual = lower(&arena, source, true, compat, mode);
        assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
        assert_eq!(actual.diagnostics, old.diagnostics);
    }
}

#[test]
fn retained_root_state_cannot_disable_the_next_ordinary_root() {
    let source = "const App = () => <ul>{rows.map(function(value) { return <i>{arguments[1]}</i>; })}</ul>; const Next = () => <p>{value}</p>;";
    let arena = Allocator::default();
    let old = lower(
        &arena,
        source,
        false,
        JsxCompatMode::Native,
        JsxOutputMode::Vdom,
    );
    let mut output = lower(
        &arena,
        source,
        true,
        JsxCompatMode::Native,
        JsxOutputMode::Vdom,
    );
    assert_eq!(output.roots.len(), 2);
    assert_eq!(output.roots.len(), old.roots.len());
    let mut roots = output.roots.iter();
    let first = roots.next().unwrap();
    assert!(first.vdom_value_children && first.l2.is_err());
    let next = roots.next().unwrap();
    let old_next = old.roots.iter().nth(1).unwrap();
    assert_same_root(next, old_next);
    assert!(next.l2.as_ref().unwrap().native);
    assert!(!output.payload.take_root(0).unwrap().unwrap().is_empty());
    assert!(output.payload.take_root(1).unwrap().is_none());
    assert!(output.payload.ensure_consumed().is_ok());
}

#[test]
fn helper_collision_in_a_default_cannot_fall_back_to_a_lossy_list() {
    let source = "const App = () => <ul>{rows.map(function callback(value = ((_openBlock) => _openBlock)(1)) { return <i>{callback.name}</i>; })}</ul>;";
    for retain in [false, true] {
        let arena = Allocator::default();
        let actual = lower(
            &arena,
            source,
            retain,
            JsxCompatMode::Native,
            JsxOutputMode::Vdom,
        );
        assert!(actual.diagnostics.iter().any(|d| d.is_error()));
        assert!(!matches!(children(&actual), [TemplateChildNode::For(_)]));
    }
}
