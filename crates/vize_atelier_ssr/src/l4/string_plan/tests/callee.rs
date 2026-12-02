use super::super::{
    SsrSegmentSource, SsrStringPayloadKind, SsrStringSegmentKind as Kind, lower_l2_to_string_plan,
};
use vize_l0::{Allocator, Box, Span, Vec};
use vize_l2::{
    expr::{ExprRef, JsExpr},
    op::{BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, DynamicName, Op, Region},
};

#[test]
fn direct_callee_consumes_its_own_fact_before_authored_props() {
    let arena = Allocator::default();
    let source = "<Local is={value}/>";
    let callee = Span::new(1, 6);
    let value = Span::new(11, 16);
    let root = Region {
        ops: Vec::from_iter_in(
            [Op::Component(Box::new_in(
                ComponentOp {
                    callee: ComponentCallee::DirectValue(
                        Box::new_in(
                            CalleeValue {
                                expression: ExprRef::Js(
                                    JsExpr::parse_in(&arena, "Local", callee).unwrap(),
                                ),
                                span: callee,
                            },
                            &arena,
                        ),
                        vize_l2::op::ComponentChildren::Slots,
                    ),
                    attributes: Vec::new_in(&arena),
                    bindings: Vec::from_iter_in(
                        [BindingOp::Bind(Box::new_in(
                            BindOp {
                                name: Some(DynamicName::Static("is")),
                                modifiers: Vec::new_in(&arena),
                                value: Some(ExprRef::Js(
                                    JsExpr::parse_in(&arena, "value", value).unwrap(),
                                )),
                                span: Span::new(7, 17),
                            },
                            &arena,
                        ))],
                        &arena,
                    ),
                    children: Region {
                        ops: Vec::new_in(&arena),
                    },
                    span: Span::new(0, source.len() as u32),
                },
                &arena,
            ))],
            &arena,
        ),
    };
    let lowered = vize_l2_to_l3::lower(&arena, &root);
    assert_eq!(lowered.partition.ops.len(), 3);
    let plan = lower_l2_to_string_plan(&arena, &root, &lowered.partition);
    assert!(plan.errors.is_empty(), "{:?}", plan.errors);
    let actual: std::vec::Vec<_> = plan
        .plan
        .segments
        .iter()
        .map(|segment| {
            (
                segment.kind,
                segment.fact,
                segment
                    .payload
                    .map(|payload| (payload.kind, payload.source)),
            )
        })
        .collect();
    assert_eq!(
        actual,
        [
            (Kind::Component, 0, None),
            (
                Kind::ComponentCallee,
                1,
                Some((SsrStringPayloadKind::Expression, "Local"))
            ),
            (
                Kind::DynamicAttribute,
                2,
                Some((SsrStringPayloadKind::Expression, "value"))
            ),
            (Kind::CloseComponent, 0, None),
        ]
    );
    let [_, segment, _, _] = plan.plan.segments.as_slice() else {
        panic!("complete direct component plan");
    };
    let SsrSegmentSource::Callee(planned) = segment.source else {
        panic!("typed callee operand");
    };
    let Op::Component(component) = &root.ops[0] else {
        panic!("component root");
    };
    assert!(core::ptr::eq(
        planned,
        component.callee.direct_value().unwrap()
    ));
}
