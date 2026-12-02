//! Producer invariants behind the independently pinned component references.

use oxc_ast::ast::{Expression, Statement};
use oxc_parser::Parser;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use vize_l0::Allocator;
use vize_l2::component::Exec;
use vize_l2::expr::ExprRef;
use vize_l2::op::{BindingOp, ComponentCallee, DynamicName, Op};
use vize_l2::walk::{NodeRef, PageWalk, visit_nodes};

use super::{BooleanBindings, JsxComponent, JsxL2Ir, JsxRoot, VIZE, lower_component};

#[test]
fn direct_callee_retains_original_reference_and_replaces_only_synthetic_is() {
    let input = Allocator::default();
    let output = Allocator::default();
    let source = "import Bound from './b'; const A = <Bound is={read()} id={next()} />;";
    let parsed = Parser::new(input.as_oxc(), source, SourceType::jsx()).parse();
    assert!(parsed.diagnostics.is_empty());
    let scoping = SemanticBuilder::new()
        .build(&parsed.program)
        .semantic
        .into_scoping();
    let Some(Statement::VariableDeclaration(declaration)) = parsed.program.body.last() else {
        panic!("variable");
    };
    let Some(Expression::JSXElement(element)) = declaration.declarations[0].init.as_ref() else {
        panic!("JSX");
    };
    let oxc_ast::ast::JSXElementName::IdentifierReference(original) = &element.opening_element.name
    else {
        panic!("reference");
    };
    let original_id = original.reference_id.get().expect("semantic reference");
    let booleans = BooleanBindings::collect(&parsed.program, Some(&scoping));
    let lowered = lower_component(
        &output,
        &JsxL2Ir {
            source,
            scoping: Some(&scoping),
            booleans: &booleans,
        },
        &VIZE,
        JsxComponent {
            name: Some("A"),
            exec: Exec::ReRender,
        },
        JsxRoot::Element(element),
    )
    .expect("accepted JSX");
    let [Op::Component(component)] = lowered.body.root.ops.as_slice() else {
        panic!("component");
    };
    let ComponentCallee::DirectValue(callee, _) = &component.callee else {
        panic!("direct");
    };
    let ExprRef::Js(value) = callee.expression else {
        panic!("retained JS");
    };
    let Expression::Identifier(retained) = value.ast else {
        panic!("retained identifier");
    };
    assert_eq!(retained.reference_id.get(), Some(original_id));
    assert_eq!(value.source, "Bound");
    assert!(value.matches_authored_source(source));
    assert_eq!(component.bindings.len(), 2);
    for (binding, name, expression) in component
        .bindings
        .iter()
        .zip(["is", "id"])
        .zip(["read()", "next()"])
        .map(|((binding, name), expression)| (binding, name, expression))
    {
        let BindingOp::Bind(bind) = binding else {
            panic!("authored binding");
        };
        assert!(matches!(bind.name, Some(DynamicName::Static(actual)) if actual == name));
        assert_eq!(bind.value.expect("authored value").source(), expression);
    }
    let mut nodes = std::vec::Vec::new();
    let mut walk = PageWalk::new();
    visit_nodes(&mut walk, &lowered.body.root.ops, &mut |id, node| {
        nodes.push((
            id.index(),
            match node {
                NodeRef::Op(_) => "owner",
                NodeRef::Callee(_) => "callee",
                NodeRef::Binding(_) => "binding",
            },
        ));
    })
    .unwrap();
    assert_eq!(
        nodes,
        [(0, "owner"), (1, "callee"), (2, "binding"), (3, "binding")]
    );
    assert_eq!(walk.minted(), lowered.op_count);
    drop(parsed);
    drop(input);
    assert_eq!(callee.expression.source(), "Bound");
    assert_eq!(retained.reference_id.get(), Some(original_id));
}
