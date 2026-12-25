//! Whole-root compatibility controls; original sources and old packets remain.

use super::fixture::{assert_same_root, lower};
use crate::{JsxCompatMode, JsxOutputMode};
use vize_ast::TemplateChildNode;
use vize_shared_lib::Allocator;

const CALL: &str = "rows.map(function(value) { return <i title={false && this}/>; })";

#[test]
fn quoted_template_slot_and_late_or_suppressed_profiles_keep_the_complete_old_packet() {
    for source in [
        vize_shared_lib::cstr!(
            "const App = () => <Comp><template v-slot=\"{{_createElementVNode}}\">{{{CALL}}}</template></Comp>;"
        ),
        vize_shared_lib::cstr!(
            "const App = () => <main>{{{CALL}}}<Comp><template v-slot=\"{{_createElementVNode}}\"><b/></template></Comp></main>;"
        ),
        vize_shared_lib::cstr!(
            "const App = () => <Comp v-slots={{{{default: () => <b/>}}}}>{{{CALL}}}</Comp>;"
        ),
        vize_shared_lib::cstr!("const App = () => <main>{{{CALL}}}<b v-show={{visible}}/></main>;"),
        vize_shared_lib::cstr!("const App = () => <main>{{{CALL}}}<b title=\"&amp;\"/></main>;"),
        vize_shared_lib::cstr!("const App = () => <main>{{{CALL}}}<b>literal\rtext</b></main>;"),
    ] {
        let arena = Allocator::new();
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
        assert_eq!(actual.diagnostics, old.diagnostics, "{source}");
        assert_eq!(actual.roots.len(), 1);
        assert_same_root(actual.roots.first().unwrap(), old.roots.first().unwrap());
        assert!(actual.payload.take_root(0).unwrap().is_none());
        assert!(actual.payload.ensure_consumed().is_ok());
    }

    let source = vize_shared_lib::cstr!(
        "const App = () => <Comp><template v-slot=\"{{_createElementVNode}}\">{{{CALL}}}</template></Comp>;"
    );
    let arena = Allocator::new();
    let old = lower(
        &arena,
        &source,
        false,
        JsxCompatMode::Native,
        JsxOutputMode::Vdom,
    );
    let old = old.roots.first().unwrap();
    assert!(
        !old.l2.as_ref().unwrap().native,
        "actual Relief projection was admitted"
    );
    let [TemplateChildNode::Element(component)] = old.root.children.as_slice() else {
        panic!("original component");
    };
    let [TemplateChildNode::Element(template)] = component.children.as_slice() else {
        panic!("authored slot template");
    };
    assert!(matches!(
        template.children.as_slice(),
        [TemplateChildNode::For(_)]
    ));
}

#[test]
fn compatibility_is_attached_to_each_actual_root_including_later_roots() {
    for unsafe_first in [false, true] {
        let safe = vize_shared_lib::cstr!("const Safe = () => <ul>{{{CALL}}}<b/>{{{CALL}}}</ul>;");
        let unsafe_root = vize_shared_lib::cstr!(
            "const Unsafe = () => <Comp><template v-slot=\"{{_createElementVNode}}\">{{{CALL}}}</template></Comp>;"
        );
        let source = if unsafe_first {
            vize_shared_lib::cstr!("{unsafe_root} {safe}")
        } else {
            vize_shared_lib::cstr!("{safe} {unsafe_root}")
        };
        let arena = Allocator::new();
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
        assert_eq!(actual.roots.len(), 2);
        assert_eq!(actual.diagnostics, old.diagnostics);
        for ordinal in 0..actual.roots.len() {
            let unsafe_root = (ordinal == 0) == unsafe_first;
            let calls = actual.payload.take_root(ordinal).unwrap();
            let actual_root = actual.roots.get(ordinal).unwrap();
            let old_root = old.roots.get(ordinal).unwrap();
            if unsafe_root {
                assert_same_root(actual_root, old_root);
                assert!(calls.is_none());
            } else {
                assert!(!calls.unwrap().is_empty());
                assert_eq!(
                    actual_root.l2.as_ref().unwrap_err(),
                    &crate::l2::L2Refusal::CompoundExpression
                );
                let [TemplateChildNode::Element(ul)] = actual_root.root.children.as_slice() else {
                    panic!("safe intrinsic root");
                };
                assert!(matches!(
                    ul.children.as_slice(),
                    [
                        TemplateChildNode::Element(_),
                        TemplateChildNode::Element(_),
                        TemplateChildNode::Element(_)
                    ]
                ));
            }
        }
        assert!(actual.payload.ensure_consumed().is_ok());
    }
}
