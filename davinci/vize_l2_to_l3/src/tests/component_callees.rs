use vize_l0::{Allocator, Box, Span, Vec};
use vize_l2::{
    expr::ExprRef,
    op::{BindOp, BindingOp, CalleeValue, ComponentCallee, ComponentOp, DynamicName, Op, Region},
};
use vize_l3::{
    op::{EdgeKind, OpId, OpKind},
    operand::OperandRole,
    verify::verify,
};

fn fixture(output: &Allocator) -> crate::Lowered<'_> {
    let input = Allocator::default();
    let source = "<Chosen is={read()} id={next()} />";
    let at = |text: &str| {
        let start = source.find(text).unwrap() as u32;
        Span::new(start, start + text.len() as u32)
    };
    let value = ExprRef::parse_js_in(&input, "Chosen", at("Chosen"));
    let mut bindings = Vec::new_in(&&input);
    for (name, text, authored) in [
        ("is", "read()", "is={read()}"),
        ("id", "next()", "id={next()}"),
    ] {
        bindings.push(BindingOp::Bind(Box::new_in(
            BindOp {
                name: Some(DynamicName::Static(name)),
                value: Some(ExprRef::parse_js_in(&input, text, at(text))),
                modifiers: Vec::new_in(&&input),
                span: at(authored),
            },
            &&input,
        )));
    }
    let mut root = Region {
        ops: Vec::new_in(&&input),
    };
    root.ops.push(Op::Component(Box::new_in(
        ComponentOp {
            callee: ComponentCallee::DirectValue(
                Box::new_in(
                    CalleeValue {
                        expression: value,
                        span: value.span(),
                    },
                    &&input,
                ),
                vize_l2::op::ComponentChildren::Slots,
            ),
            attributes: Vec::new_in(&&input),
            bindings,
            children: Region {
                ops: Vec::new_in(&&input),
            },
            span: Span::new(0, source.len() as u32),
        },
        &&input,
    )));
    crate::lower(output, &root)
}

#[test]
fn direct_callee_occupies_the_original_effect_slot_before_all_authored_props() {
    let output = Allocator::default();
    let lowered = fixture(&output);
    assert_eq!(
        lowered
            .l3ir
            .ops
            .iter()
            .map(|op| (op.id.index(), op.kind))
            .collect::<std::vec::Vec<_>>(),
        [
            (0, OpKind::CreateComponent),
            (1, OpKind::EvaluateCallee),
            (2, OpKind::SetProp),
            (3, OpKind::SetProp),
        ]
    );
    assert!(lowered.l3ir.ops.iter().all(|op| op.effect.is_some()));
    let callee = lowered
        .l3ir
        .operands
        .iter()
        .filter(|operand| operand.op == OpId::new(1))
        .collect::<std::vec::Vec<_>>();
    assert_eq!(callee.len(), 1);
    assert_eq!(callee[0].role, OperandRole::Value);
    assert_eq!(callee[0].target, Some(OpId::new(0)));
    assert_eq!(callee[0].value.text, "Chosen");
    assert_eq!(
        lowered
            .l3ir
            .edges
            .iter()
            .filter(|edge| edge.kind == EdgeKind::EffectOrder)
            .map(|edge| (edge.from.index(), edge.to.index()))
            .collect::<std::vec::Vec<_>>(),
        [(0, 1), (1, 2), (2, 3)]
    );
    assert!(verify(&lowered.l3ir).is_empty());
}

#[test]
fn callee_graph_rejects_missing_duplicate_wrong_target_and_prop_masquerade() {
    for invalid in 0..6 {
        let output = Allocator::default();
        let mut lowered = fixture(&output);
        let index = lowered
            .l3ir
            .operands
            .iter()
            .position(|operand| operand.op == OpId::new(1))
            .unwrap();
        match invalid {
            0 => {
                lowered.l3ir.operands.remove(index);
            }
            1 => {
                let duplicate = lowered.l3ir.operands[index];
                lowered.l3ir.operands.push(duplicate);
            }
            2 => lowered.l3ir.operands[index].target = Some(OpId::new(2)),
            3 => lowered.l3ir.operands[index].role = OperandRole::BindingKind,
            4 => lowered.l3ir.ops[1].effect = None,
            5 => lowered.l3ir.operands[index].value.kind = vize_l3::operand::ValueKind::Literal,
            _ => unreachable!(),
        }
        assert!(
            !verify(&lowered.l3ir).is_empty(),
            "invalid callee {invalid}"
        );
    }
}
