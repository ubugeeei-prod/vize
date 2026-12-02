use super::build_prepared_vapor;
use crate::decision::vapor::{VaporPart, VaporRejection, VaporUnsupported};
use vize_l0::{Allocator, Span, id::NodeId};
use vize_l1::markup::tsrx::parse;
use vize_l2::{expr::ExprRef, lang::tsrx::lower, op::Op};

#[test]
fn static_original_region_uses_the_same_ops_and_closed_root_part_range() {
    let arena = Allocator::default();
    let source = "const A = <div class=\"box\"><span>hello</span><br /></div>;";
    let module = parse(&arena, source);
    let owner = lower(&arena, &module).unwrap();
    let region = owner.original_regions().next().unwrap();
    let original = region.artifact();
    let prepared = build_prepared_vapor(region).unwrap();
    assert!(core::ptr::eq(prepared.artifact(), original));
    assert!(core::ptr::eq(prepared.artifact().source(), source));
    let facts = prepared.vapor().unwrap();
    assert_eq!(facts.unsupported(), []);
    assert_eq!(facts.inherit_attrs(), Some(NodeId::FIRST));
    assert_eq!(facts.roots().len(), 1);
    let parts = facts.parts(&facts.roots()[0]).unwrap();
    let rows = parts
        .iter()
        .map(|part| match part {
            VaporPart::Open { element, void, .. } => ("open", element.tag, *void),
            VaporPart::Close { element, .. } => ("close", element.tag, false),
            VaporPart::Text { text, .. } => ("text", text.content, false),
            _ => ("other", "", false),
        })
        .collect::<alloc::vec::Vec<_>>();
    assert_eq!(
        rows.as_slice(),
        &[
            ("open", "div", false),
            ("open", "span", false),
            ("text", "hello", false),
            ("close", "span", false),
            ("open", "br", true),
            ("close", "div", false),
        ]
    );
    let [Op::Element(root)] = original.root().ops.as_slice() else {
        panic!("original div");
    };
    let VaporPart::Open { element, .. } = parts[0] else {
        panic!("borrowed opening");
    };
    assert!(core::ptr::eq(element, root.as_ref()));
    assert_eq!(element.attributes[0].value, Some("box"));
}

#[test]
fn equal_foreign_region_cannot_supply_the_prepared_vapor_root_range() {
    let arena = Allocator::default();
    let source = "const A = <><span>one</span><span>two</span></>;";
    let first_module = parse(&arena, source);
    let other_module = parse(&arena, source);
    let first_owner = lower(&arena, &first_module).unwrap();
    let other_owner = lower(&arena, &other_module).unwrap();
    let first = build_prepared_vapor(first_owner.original_regions().next().unwrap()).unwrap();
    let other = build_prepared_vapor(other_owner.original_regions().next().unwrap()).unwrap();
    let facts = first.vapor().unwrap();
    assert_eq!(facts.unsupported(), []);
    assert_eq!(facts.inherit_attrs(), None);
    assert_eq!(facts.roots().len(), 2);
    assert_eq!(facts.parts(&facts.roots()[0]).unwrap().len(), 3);
    assert_eq!(facts.parts(&facts.roots()[1]).unwrap().len(), 3);
    assert!(facts.parts(&other.vapor().unwrap().roots()[0]).is_none());
}

#[test]
fn dynamic_original_child_is_not_promoted_to_setup_authority_or_reparsed() {
    let arena = Allocator::default();
    let source = "const A = <div>{value}</div>;";
    let module = parse(&arena, source);
    let owner = lower(&arena, &module).unwrap();
    let region = owner.original_regions().next().unwrap();
    let [Op::Element(root)] = region.artifact().root().ops.as_slice() else {
        panic!("div");
    };
    let [Op::ChildValue(child)] = root.children.ops.as_slice() else {
        panic!("original child");
    };
    let ExprRef::Js(expression) = child.expression else {
        panic!("retained host AST");
    };
    let original_ast = expression.ast;
    let prepared = build_prepared_vapor(region).unwrap();
    let start = source.find("{value}").unwrap() as u32;
    assert_eq!(
        prepared.vapor().unwrap().unsupported(),
        &[VaporRejection {
            node: NodeId::from_index(1).unwrap(),
            span: Span::new(start, start + 7),
            reason: VaporUnsupported::Operation,
        }]
    );
    let [Op::Element(again)] = prepared.artifact().root().ops.as_slice() else {
        panic!("same div");
    };
    let [Op::ChildValue(again)] = again.children.ops.as_slice() else {
        panic!("same child");
    };
    let ExprRef::Js(again) = again.expression else {
        panic!("same host expression");
    };
    assert!(core::ptr::eq(again.ast, original_ast));
}
