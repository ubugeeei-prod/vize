use super::visit;
use vize_l0::{Allocator, Box, Span, Vec};
use vize_l2::{
    artifact::Builder,
    expr::{ExprRef, JsExpr},
    op::{CalleeValue, ComponentCallee, ComponentChildren, Namespace},
};

#[test]
fn direct_attachment_and_probe_preserve_later_element_page_ids() {
    let arena = Allocator::default();
    let source = "<ui.A>{value}</ui.A><i/>";
    let target = ExprRef::Js(JsExpr::parse_in(&arena, "ui.A", Span::new(1, 5)).unwrap());
    let value = ExprRef::Js(JsExpr::parse_in(&arena, "value", Span::new(7, 12)).unwrap());
    let end = u32::try_from(source.find("<i/>").unwrap()).unwrap();
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .component_callee(
            ComponentCallee::DirectValue(
                Box::new_in(
                    CalleeValue {
                        expression: target,
                        span: target.span(),
                    },
                    &&arena,
                ),
                ComponentChildren::Slots,
            ),
            Vec::new_in(&&arena),
            Span::new(0, end),
            |region, _| {
                region.slot_probe_late(value, Span::new(6, 13)).unwrap();
            },
        )
        .unwrap();
    builder
        .element(
            "i",
            Namespace::Html,
            Vec::new_in(&&arena),
            Span::new(end, source.len() as u32),
            |_, _| {},
        )
        .unwrap();
    let mut parts = builder.finish().unwrap().into_parts();
    let mut next = 0;
    let mut observed = std::vec::Vec::new();
    visit(&mut parts.root, &mut next, &mut |id, op| {
        observed.push((id, op.mnemonic()))
    });
    assert_eq!(
        observed,
        [
            (0, "ui.component"),
            (2, "ui.slot-probe-late"),
            (3, "ui.element")
        ]
    );
    assert_eq!(next, 4);
}

#[test]
fn retained_zero_root_slots_and_resolved_runtime_roles_do_not_shift_following_ids() {
    use vize_l2::op::ComponentRuntimeValue;
    for callee in [
        ComponentCallee::ResolvedAssetSlots("Free"),
        ComponentCallee::ResolvedAssetArray("Free"),
        ComponentCallee::RuntimeValue(ComponentRuntimeValue::Fragment, ComponentChildren::Array),
    ] {
        let arena = Allocator::default();
        let source = "() => value <i/>";
        let host_span = Span::new(0, 11);
        let host = ExprRef::Js(JsExpr::parse_render_in(&arena, "() => value", host_span).unwrap());
        let mut builder = Builder::new(&arena, source).unwrap();
        builder
            .component_callee(callee, Vec::new_in(&&arena), host_span, |children, _| {
                children
                    .default_slot_value(host, host_span, |_, _| {})
                    .unwrap();
            })
            .unwrap();
        builder
            .element(
                "i",
                Namespace::Html,
                Vec::new_in(&&arena),
                Span::new(12, 16),
                |_, _| {},
            )
            .unwrap();
        let mut parts = builder.finish().unwrap().into_parts();
        let mut next = 0;
        let mut observed = std::vec::Vec::new();
        visit(&mut parts.root, &mut next, &mut |id, op| {
            observed.push((id, op.mnemonic()))
        });
        assert_eq!(
            observed,
            [
                (0, "ui.component"),
                (1, "ui.default-slot-value"),
                (2, "ui.element")
            ]
        );
        assert_eq!(next, 3);
    }
}
