//! Neutral slot use and component child policy survive the flat graph.
use vize_l0::{Allocator, Span};
use vize_l2::{artifact::Builder, expr::ExprRef};
use vize_l3::{op::OpKind, operand::OperandRole, verify::verify};

#[test]
fn scalar_probes_are_distinct_dynamic_operations_with_one_retained_operand() {
    let arena = Allocator::default();
    let source = "value";
    let span = Span::new(0, 5);
    let value = ExprRef::parse_js_in(&arena, source, span);
    let mut builder = Builder::new(&arena, source).unwrap();
    builder.slot_probe_late(value, span).unwrap();
    builder.slot_probe_once(value, span).unwrap();
    let tree = builder.finish().unwrap();
    let output = Allocator::default();
    let lowered = crate::lower(&output, tree.root());
    assert_eq!(
        lowered
            .l3ir
            .ops
            .iter()
            .map(|op| op.kind)
            .collect::<std::vec::Vec<_>>(),
        [OpKind::SlotProbeLate, OpKind::SlotProbeOnce]
    );
    assert!(lowered.l3ir.ops.iter().all(|op| op.effect.is_some()));
    assert_eq!(lowered.l3ir.operands.len(), 2);
    assert!(
        lowered
            .l3ir
            .operands
            .iter()
            .all(|operand| operand.role == OperandRole::ChildValue && operand.value.text == source)
    );
    assert!(verify(&lowered.l3ir).is_empty());
}

#[test]
fn retained_zero_region_slot_forms_keep_explicit_kinds_without_synthetic_nodes() {
    let arena = Allocator::default();
    for (source, object, expected) in [
        (
            "function (x) { return [x]; }",
            false,
            OpKind::DefaultSlotValue,
        ),
        (
            "{ get named() { return value; } }",
            true,
            OpKind::SlotObjectProperties,
        ),
    ] {
        let span = Span::new(0, source.len() as u32);
        let value =
            ExprRef::Js(vize_l2::expr::JsExpr::parse_render_in(&arena, source, span).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        if object {
            builder
                .slot_object_properties(value, span, |_, _| {})
                .unwrap();
        } else {
            builder.default_slot_value(value, span, |_, _| {}).unwrap();
        }
        let tree = builder.finish().unwrap();
        let output = Allocator::default();
        let lowered = crate::lower(&output, tree.root());
        assert_eq!(lowered.l3ir.ops.len(), 1);
        assert_eq!(lowered.l3ir.ops[0].kind, expected);
        assert_eq!(lowered.l3ir.regions.len(), 1);
        assert_eq!(lowered.l3ir.operands.len(), 1);
        assert_eq!(lowered.l3ir.operands[0].value.text, source);
        assert!(verify(&lowered.l3ir).is_empty());
    }
}

#[test]
fn resolved_assets_runtime_values_and_array_policies_have_lossless_operands() {
    use vize_l2::op::{
        ComponentCallee, ComponentChildren, ComponentOp, ComponentRuntimeValue, Op, Region,
    };
    for (callee, resolution, children) in [
        (ComponentCallee::Asset("Fragment0"), None, None),
        (
            ComponentCallee::ResolvedAssetSlots("Fragment0"),
            Some("resolved-asset"),
            Some("slots"),
        ),
        (
            ComponentCallee::ResolvedAssetArray("Fragment0"),
            Some("resolved-asset"),
            Some("array"),
        ),
        (
            ComponentCallee::RuntimeValue(
                ComponentRuntimeValue::Fragment,
                ComponentChildren::Array,
            ),
            Some("runtime-fragment"),
            Some("array"),
        ),
    ] {
        let arena = Allocator::default();
        let mut root = Region {
            ops: vize_l0::Vec::new_in(&&arena),
        };
        root.ops.push(Op::Component(vize_l0::Box::new_in(
            ComponentOp {
                callee,
                attributes: vize_l0::Vec::new_in(&&arena),
                bindings: vize_l0::Vec::new_in(&&arena),
                children: Region {
                    ops: vize_l0::Vec::new_in(&&arena),
                },
                span: Span::new(0, 16),
            },
            &&arena,
        )));
        let output = Allocator::default();
        let mut lowered = crate::lower(&output, &root);
        assert_eq!(lowered.l3ir.ops.len(), 1);
        let value = |role| {
            lowered
                .l3ir
                .operands
                .iter()
                .find(|operand| operand.role == role)
                .map(|operand| operand.value.text)
        };
        assert_eq!(value(OperandRole::ComponentResolution), resolution);
        assert_eq!(value(OperandRole::ComponentChildren), children);
        assert!(verify(&lowered.l3ir).is_empty());
        if let Some(policy) = lowered
            .l3ir
            .operands
            .iter_mut()
            .find(|operand| operand.role == OperandRole::ComponentChildren)
        {
            policy.value.text = "infer-from-tag";
            assert!(!verify(&lowered.l3ir).is_empty());
        }
    }
}

#[test]
fn call_probe_owns_its_lazy_region_and_does_not_flatten_into_a_scalar_probe() {
    let arena = Allocator::default();
    let source = "invoke(<a/>)";
    let span = Span::new(0, source.len() as u32);
    let value = ExprRef::Js(vize_l2::expr::JsExpr::parse_render_in(&arena, source, span).unwrap());
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .render_slot_probe_once(value, span, |regions, _| {
            regions
                .region(Span::new(7, 11), |children, _| {
                    children
                        .element(
                            "a",
                            vize_l2::op::Namespace::Html,
                            vize_l0::Vec::new_in(&&arena),
                            Span::new(7, 11),
                            |_, _| {},
                        )
                        .unwrap();
                })
                .unwrap();
        })
        .unwrap();
    let tree = builder.finish().unwrap();
    let output = Allocator::default();
    let lowered = crate::lower(&output, tree.root());
    assert_eq!(lowered.l3ir.ops.len(), 2);
    assert_eq!(lowered.l3ir.ops[0].kind, OpKind::RenderSlotProbeOnce);
    assert_eq!(lowered.l3ir.regions.len(), 2);
    assert_eq!(lowered.l3ir.regions[1].owner, Some(lowered.l3ir.ops[0].id));
    assert!(lowered.l3ir.ops.iter().all(|op| op.effect.is_some()));
    assert!(verify(&lowered.l3ir).is_empty());
}
