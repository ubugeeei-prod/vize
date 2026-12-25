use super::{L2Refusal, try_lower_root};
use crate::{JsxCompatMode, JsxLang, JsxOutputMode, lower::BabelLoweringOptions};
use vize_ast::{CompoundExpressionChild, TemplateChildNode};
use vize_ir_l2::op::Op;
use vize_shared_lib::Allocator;

#[test]
fn actual_client_jsx_mint_owns_the_child_role_without_changing_analysis_or_vapor() {
    let allocator = Allocator::new();
    let source = "const App=()=> <main>{state.value}</main>;";
    for (mode, lane, expected) in [
        (JsxOutputMode::Vdom, true, true),
        (JsxOutputMode::Vdom, false, false),
        (JsxOutputMode::Vapor, true, false),
    ] {
        let (lowered, _) = crate::lower_source_with_compat(
            &allocator,
            allocator.as_oxc(),
            source,
            JsxLang::Jsx,
            JsxCompatMode::Native,
            mode,
            BabelLoweringOptions {
                vdom_lane: lane,
                ..Default::default()
            },
        );
        assert!(!lowered.has_errors());
        let root = &lowered.roots[0];
        assert_eq!(root.vdom_value_children, expected);
        let l2 = root.l2.as_ref().expect("lossless native projection");
        assert_eq!(l2.features.has_child_values(), expected);
        let Op::Element(element) = &l2.root.ops[0] else {
            panic!("intrinsic element")
        };
        assert_eq!(
            matches!(&element.children.ops[0], Op::ChildValue(_)),
            expected
        );
        if let Op::ChildValue(child) = &element.children.ops[0] {
            assert_eq!(child.expression.source(), "state.value");
            assert_eq!(
                child.expression.span().start,
                source.find("state.value").unwrap() as u32
            );
        }
    }
}

#[test]
fn unmarked_or_malformed_compounds_keep_the_original_transformed_child_refusal() {
    let allocator = Allocator::new();
    let source = "const App=()=> <main>{state.value}</main>;";
    let (mut lowered, _) = crate::lower_source_with_compat(
        &allocator,
        allocator.as_oxc(),
        source,
        JsxLang::Jsx,
        JsxCompatMode::Native,
        JsxOutputMode::Vdom,
        BabelLoweringOptions {
            vdom_lane: true,
            ..Default::default()
        },
    );
    let root = &mut lowered.roots[0].root;
    let TemplateChildNode::Element(element) = &mut root.children[0] else {
        panic!("original element")
    };
    let TemplateChildNode::CompoundExpression(compound) = &mut element.children[0] else {
        panic!("real JSX producer carrier")
    };
    compound.is_jsx_child_value = false;
    assert!(matches!(
        try_lower_root(&allocator, source, root),
        Err(L2Refusal::TransformedChild)
    ));
    let TemplateChildNode::Element(element) = &mut root.children[0] else {
        unreachable!()
    };
    let TemplateChildNode::CompoundExpression(compound) = &mut element.children[0] else {
        unreachable!()
    };
    compound.is_jsx_child_value = true;
    compound
        .children
        .push(CompoundExpressionChild::String(" + 1"));
    assert!(matches!(
        try_lower_root(&allocator, source, root),
        Err(L2Refusal::TransformedChild)
    ));
}

#[test]
fn babel_raw_roles_require_complete_patching_without_native_l2_facts() {
    let allocator = Allocator::new();
    let source = "const App=()=> <main>{state.value}</main>;";
    for vdom_compat in [false, true] {
        let (lowered, _) = crate::lower_source_with_compat(
            &allocator,
            allocator.as_oxc(),
            source,
            JsxLang::Jsx,
            JsxCompatMode::Babel,
            JsxOutputMode::Vdom,
            BabelLoweringOptions {
                vdom_lane: true,
                vdom_compat,
                ..Default::default()
            },
        );
        assert!(!lowered.has_errors());
        let root = &lowered.roots[0];
        assert_eq!(root.vdom_value_children, vdom_compat);
        let TemplateChildNode::Element(element) = &root.root.children[0] else {
            panic!("original element")
        };
        if !vdom_compat {
            let TemplateChildNode::Interpolation(interpolation) = &element.children[0] else {
                panic!("generic compatibility lowering retains template interpolation")
            };
            let vize_ast::ExpressionNode::Simple(expression) = &interpolation.content else {
                panic!("original authored expression")
            };
            assert_eq!(expression.content, "state.value");
            let l2 = root.l2.as_ref().expect("generic interpolation projection");
            assert!(!l2.features.has_child_values());
            let Op::Element(element) = &l2.root.ops[0] else {
                panic!("original projected element")
            };
            assert!(matches!(&element.children.ops[0], Op::Interpolation(_)));
        } else {
            assert!(matches!(root.l2.as_ref(), Err(L2Refusal::TransformedChild)));
            let TemplateChildNode::CompoundExpression(compound) = &element.children[0] else {
                panic!("original raw compound")
            };
            assert!(!compound.is_jsx_child_value);
            assert!(!compound.jsx_child_needs_grouping);
            let [CompoundExpressionChild::Simple(expression)] = compound.children.as_slice() else {
                panic!("one original raw expression")
            };
            assert_eq!(expression.content, "state.value");
        }
    }
}
