use super::build_prepared_ssr;
use crate::decision::ssr::{SsrPart, SsrRejection, SsrUnsupported};
use vize_l0::{Allocator, Span, id::NodeId};
use vize_l1::markup::tsrx::parse;
use vize_l2::{expr::ExprRef, lang::tsrx::lower, op::Op};

#[test]
fn static_original_region_facts_borrow_exact_ops_and_keep_root_and_void_semantics() {
    let arena = Allocator::default();
    let source = "const A = <div class=\"box\"><span>hello</span><br /></div>;";
    let module = parse(&arena, source);
    let owner = lower(&arena, &module).unwrap();
    let region = owner.original_regions().next().unwrap();
    let original = region.artifact();
    let prepared = build_prepared_ssr(region).unwrap();
    assert!(core::ptr::eq(prepared.artifact(), original));
    assert!(core::ptr::eq(prepared.artifact().source(), source));
    let facts = prepared.ssr().unwrap();
    assert_eq!(facts.unsupported(), []);
    assert_eq!(facts.inherit_attrs(), Some(NodeId::FIRST));
    assert!(!facts.fragment());
    let rows = facts
        .parts()
        .iter()
        .map(|part| match part {
            SsrPart::Open { element, void, .. } => ("open", element.tag, *void),
            SsrPart::Close { element, .. } => ("close", element.tag, false),
            SsrPart::Text { text, .. } => ("text", text.content, false),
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
    let SsrPart::Open { element, .. } = facts.parts()[0] else {
        panic!("borrowed opening");
    };
    assert!(core::ptr::eq(element, root.as_ref()));
    assert_eq!(element.attributes[0].value, Some("box"));
}

#[test]
fn original_fragment_root_boundaries_stay_in_the_existing_kernel() {
    let arena = Allocator::default();
    let module = parse(&arena, "const A = <><span>one</span><span>two</span></>;");
    let owner = lower(&arena, &module).unwrap();
    let prepared = build_prepared_ssr(owner.original_regions().next().unwrap()).unwrap();
    let facts = prepared.ssr().unwrap();
    assert_eq!(facts.unsupported(), []);
    assert!(facts.fragment());
    assert_eq!(facts.inherit_attrs(), None);
    assert_eq!(facts.parts().len(), 6);
}

#[test]
fn dynamic_original_child_keeps_its_retained_ast_and_precise_existing_refusal() {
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
    let prepared = build_prepared_ssr(region).unwrap();
    let start = source.find("{value}").unwrap() as u32;
    assert_eq!(
        prepared.ssr().unwrap().unsupported(),
        &[SsrRejection {
            node: NodeId::from_index(1).unwrap(),
            span: Span::new(start, start + 7),
            reason: SsrUnsupported::Operation,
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
