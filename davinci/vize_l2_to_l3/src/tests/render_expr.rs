//! Public graph laws for retained hosts and independently invoked render roots.

use alloc::vec::Vec;
use vize_l0::{Allocator, Span, String};
use vize_l2::{
    artifact::{Builder, RegionBuilder},
    expr::{ExprRef, JsExpr},
    op::Namespace,
};
use vize_l3::{
    op::{EdgeKind, L3Ir, Op, OpId, OpKind, RegionId},
    operand::{OperandRole, ValueKind},
    verify::{ViolationCode, verify},
};

use crate::{Lowered, PartitionKind, lower};

const HOST: &str = "choose(<a>static{left}{right}</a>, <b>{other}</b>)";
const SOURCE: &str = "before; choose(<a>static{left}{right}</a>, <b>{other}</b>); after";

fn at(source: &str, text: &str) -> Span {
    let start = source.find(text).unwrap() as u32;
    Span::new(start, start + text.len() as u32)
}

fn child<'a>(
    region: &mut RegionBuilder<'_, 'a>,
    arena: &'a Allocator,
    source: &'a str,
    name: &str,
) {
    let span = at(source, name);
    let text = source.get(span.start as usize..span.end as usize).unwrap();
    let js = JsExpr::parse_in(arena, text, span).unwrap();
    region.child_value(ExprRef::Js(js), span).unwrap();
}

/// Return only the new L3 arena's artifact; the authored heap text and original
/// parse arena are dropped before any test inspects the retained operand.
fn fixture(output: &Allocator) -> Lowered<'_> {
    let arena = Allocator::default();
    let source = String::from(SOURCE);
    let host_span = at(&source, HOST);
    let host_text = source
        .get(host_span.start as usize..host_span.end as usize)
        .unwrap();
    let host = ExprRef::Js(JsExpr::parse_render_in(&arena, host_text, host_span).unwrap());
    let mut builder = Builder::new(&arena, &source).unwrap();
    child(&mut builder.region(), &arena, &source, "before");
    builder
        .region()
        .render_expr(host, host_span, |regions, _| {
            for (tag, root, values) in [
                ("a", "<a>static{left}{right}</a>", &["left", "right"][..]),
                ("b", "<b>{other}</b>", &["other"][..]),
            ] {
                let span = at(&source, root);
                regions
                    .region(span, |children, _| {
                        children
                            .element(
                                tag,
                                Namespace::Html,
                                vize_l0::Vec::new_in(&&arena),
                                span,
                                |children, _| {
                                    if tag == "a" {
                                        children.text("static", at(&source, "static")).unwrap();
                                    }
                                    for name in values {
                                        child(children, &arena, &source, name);
                                    }
                                },
                            )
                            .unwrap();
                    })
                    .unwrap();
            }
        })
        .unwrap();
    child(&mut builder.region(), &arena, &source, "after");
    let artifact = builder.finish().unwrap();
    lower(output, artifact.root())
}

fn operation<'a>(ir: &'a L3Ir<'_>, span: Span) -> &'a Op {
    let matches: Vec<_> = ir.ops.iter().filter(|op| op.span == span).collect();
    assert_eq!(
        matches.len(),
        1,
        "each authored operation is represented once"
    );
    matches[0]
}

fn contains_region(ir: &L3Ir<'_>, ancestor: RegionId, mut child: RegionId) -> bool {
    for _ in 0..=ir.regions.len() {
        if child == ancestor {
            return true;
        }
        let Some(parent) = ir
            .regions
            .iter()
            .find(|region| region.id == child)
            .and_then(|region| region.parent)
        else {
            return false;
        };
        child = parent;
    }
    panic!("region ancestry must be acyclic");
}

#[test]
fn host_retains_child_value_role_and_exact_authored_source_after_the_parse_arena_drops() {
    let output = Allocator::default();
    let lowered = fixture(&output);
    assert_eq!(verify(&lowered.l3ir), []);
    let host = operation(&lowered.l3ir, at(SOURCE, HOST));
    assert_eq!(host.kind, OpKind::RenderExpr);
    assert!(host.effect.is_some());
    let operands: Vec<_> = lowered
        .l3ir
        .operands
        .iter()
        .filter(|operand| operand.op == host.id)
        .collect();
    assert_eq!(operands.len(), 1);
    let operand = operands[0];
    assert_eq!(
        (operand.role, operand.value.kind),
        (OperandRole::ChildValue, ValueKind::Js)
    );
    assert_eq!(
        (operand.value.text, operand.value.span),
        (HOST, at(SOURCE, HOST))
    );
    assert!(operand.name.is_none() && operand.region.is_none() && operand.target.is_none());
    let owned: Vec<_> = lowered
        .l3ir
        .regions
        .iter()
        .filter(|region| region.owner == Some(host.id))
        .collect();
    assert_eq!(
        owned.iter().map(|region| region.span).collect::<Vec<_>>(),
        [
            at(SOURCE, "<a>static{left}{right}</a>"),
            at(SOURCE, "<b>{other}</b>")
        ]
    );
    assert!(
        owned
            .iter()
            .all(|region| region.parent == Some(host.region))
    );
    assert_ne!(owned[0].id, owned[1].id);
    for op in &lowered.l3ir.ops {
        if op.id == host.id
            || owned
                .iter()
                .any(|root| contains_region(&lowered.l3ir, root.id, op.region))
        {
            assert!(
                op.effect.is_some(),
                "lazy descendants remain dynamic: {op:?}"
            );
            assert_eq!(
                lowered
                    .partition
                    .ops
                    .iter()
                    .find(|fact| fact.op == op.id)
                    .unwrap()
                    .kind,
                PartitionKind::Dynamic
            );
        }
    }
}

#[test]
fn effect_edges_order_each_lazy_execution_locally_without_eager_cross_region_dependencies() {
    let output = Allocator::default();
    let lowered = fixture(&output);
    let ir = &lowered.l3ir;
    assert_eq!(verify(ir), []);
    let host = operation(ir, at(SOURCE, HOST));
    let before = operation(ir, at(SOURCE, "before")).id;
    let after = operation(ir, at(SOURCE, "after")).id;
    let roots: Vec<_> = ir
        .regions
        .iter()
        .filter(|region| region.owner == Some(host.id))
        .map(|region| region.id)
        .collect();
    let execution = |id: OpId| {
        let op = ir.ops.iter().find(|op| op.id == id).unwrap();
        roots
            .iter()
            .copied()
            .find(|&root| contains_region(ir, root, op.region))
    };
    let edges: Vec<_> = ir
        .edges
        .iter()
        .filter(|edge| edge.kind == EdgeKind::EffectOrder)
        .collect();
    let outer: Vec<_> = edges
        .iter()
        .filter(|edge| execution(edge.from).is_none() && execution(edge.to).is_none())
        .map(|edge| (edge.from, edge.to))
        .collect();
    assert_eq!(outer, [(before, host.id), (host.id, after)]);
    for edge in &edges {
        assert_eq!(
            execution(edge.from),
            execution(edge.to),
            "an effect edge must never invoke another lazy region: {edge:?}"
        );
    }
    let left = operation(ir, at(SOURCE, "left")).id;
    let right = operation(ir, at(SOURCE, "right")).id;
    assert!(
        edges
            .iter()
            .any(|edge| (edge.from, edge.to) == (left, right)),
        "independent invocation must preserve local execution order"
    );
    assert_eq!(
        edges
            .iter()
            .filter(|edge| edge.to == after)
            .map(|edge| edge.from)
            .collect::<Vec<_>>(),
        [host.id]
    );
    assert_eq!(
        ir.edges
            .iter()
            .filter(|edge| edge.kind == EdgeKind::DomOrder && edge.to == after)
            .map(|edge| edge.from)
            .collect::<Vec<_>>(),
        [host.id],
        "the enclosing DOM sibling sequence also continues from the host",
    );
}

#[test]
fn verifier_rejects_a_host_operand_disguised_as_text_or_assigned_to_a_non_child_operation() {
    let output = Allocator::default();
    let mut lowered = fixture(&output);
    let host = *operation(&lowered.l3ir, at(SOURCE, HOST));
    let operand = lowered
        .l3ir
        .operands
        .iter_mut()
        .find(|operand| operand.op == host.id)
        .unwrap();
    operand.role = OperandRole::Text;
    let invalid = verify(&lowered.l3ir);
    assert!(
        invalid
            .iter()
            .any(|violation| violation.code == ViolationCode::Operand
                && violation.span == at(SOURCE, HOST))
    );
    lowered
        .l3ir
        .operands
        .iter_mut()
        .find(|operand| operand.op == host.id)
        .unwrap()
        .role = OperandRole::ChildValue;
    lowered
        .l3ir
        .ops
        .iter_mut()
        .find(|op| op.id == host.id)
        .unwrap()
        .kind = OpKind::SetText;
    let invalid = verify(&lowered.l3ir);
    assert!(
        invalid
            .iter()
            .any(|violation| violation.code == ViolationCode::Operand
                && violation.span == at(SOURCE, HOST))
    );
    lowered
        .l3ir
        .ops
        .iter_mut()
        .find(|op| op.id == host.id)
        .unwrap()
        .kind = OpKind::RenderExpr;
    assert_eq!(verify(&lowered.l3ir), []);
}

#[test]
fn nested_lazy_hosts_restore_each_invocations_own_continuation() {
    let arena = Allocator::default();
    let source = "before; pick(<a>{branch(<c/>, <d/>)}{local}</a>, <b/>); after";
    let outer_text = "pick(<a>{branch(<c/>, <d/>)}{local}</a>, <b/>)";
    let inner_text = "branch(<c/>, <d/>)";
    let outer =
        ExprRef::Js(JsExpr::parse_render_in(&arena, outer_text, at(source, outer_text)).unwrap());
    let inner =
        ExprRef::Js(JsExpr::parse_render_in(&arena, inner_text, at(source, inner_text)).unwrap());
    let mut builder = Builder::new(&arena, source).unwrap();
    child(&mut builder.region(), &arena, source, "before");
    builder
        .region()
        .render_expr(outer, at(source, outer_text), |regions, _| {
            let span = at(source, "<a>{branch(<c/>, <d/>)}{local}</a>");
            regions
                .region(span, |children, _| {
                    children
                        .element(
                            "a",
                            Namespace::Html,
                            vize_l0::Vec::new_in(&&arena),
                            span,
                            |children, _| {
                                children
                                    .render_expr(inner, at(source, inner_text), |regions, _| {
                                        for (tag, text) in [("c", "<c/>"), ("d", "<d/>")] {
                                            let span = at(source, text);
                                            regions
                                                .region(span, |children, _| {
                                                    children
                                                        .element(
                                                            tag,
                                                            Namespace::Html,
                                                            vize_l0::Vec::new_in(&&arena),
                                                            span,
                                                            |_, _| {},
                                                        )
                                                        .unwrap();
                                                })
                                                .unwrap();
                                        }
                                    })
                                    .unwrap();
                                child(children, &arena, source, "local");
                            },
                        )
                        .unwrap();
                })
                .unwrap();
            let span = at(source, "<b/>");
            regions
                .region(span, |children, _| {
                    children
                        .element(
                            "b",
                            Namespace::Html,
                            vize_l0::Vec::new_in(&&arena),
                            span,
                            |_, _| {},
                        )
                        .unwrap();
                })
                .unwrap();
        })
        .unwrap();
    child(&mut builder.region(), &arena, source, "after");
    let artifact = builder.finish().unwrap();
    let output = Allocator::default();
    let lowered = lower(&output, artifact.root());
    let ir = &lowered.l3ir;
    assert_eq!(verify(ir), []);
    let effects: Vec<_> = ir
        .edges
        .iter()
        .filter(|edge| edge.kind == EdgeKind::EffectOrder)
        .collect();
    for (continuation, host) in [("local", inner_text), ("after", outer_text)] {
        let continuation = operation(ir, at(source, continuation)).id;
        let host = operation(ir, at(source, host)).id;
        assert_eq!(
            effects
                .iter()
                .filter(|edge| edge.to == continuation)
                .map(|edge| edge.from)
                .collect::<Vec<_>>(),
            [host]
        );
    }
    for text in ["<c/>", "<d/>"] {
        let lazy_root = operation(ir, at(source, text)).id;
        assert!(
            !effects
                .iter()
                .any(|edge| edge.from == lazy_root || edge.to == lazy_root),
            "unselected nested roots cannot be prerequisites or continuations"
        );
    }
}
