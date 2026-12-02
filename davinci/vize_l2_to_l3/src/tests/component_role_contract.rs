//! Cardinality belongs to actual explicit L3 roles, never inferred tag text.

use vize_l0::{Allocator, Span};
use vize_l2::{
    artifact::Builder,
    expr::ExprRef,
    op::{CalleeValue, ComponentCallee, ComponentChildren, ComponentRuntimeValue},
};
use vize_l3::{
    op::{L3Ir, OpId},
    operand::{Operand, OperandRole, OperandValue, ValueKind},
    verify::{Violation, ViolationCode, verify},
};

#[derive(Clone, Copy)]
enum Callee {
    Legacy,
    Direct,
    Resolved,
    Runtime,
}
fn fixture(output: &Allocator, kind: Callee) -> crate::Lowered<'_> {
    let arena = Allocator::default();
    let source = "Chosen";
    let span = Span::new(0, 6);
    let callee = match kind {
        Callee::Legacy => ComponentCallee::Asset("Chosen"),
        Callee::Resolved => ComponentCallee::ResolvedAssetSlots("Chosen"),
        Callee::Runtime => {
            ComponentCallee::RuntimeValue(ComponentRuntimeValue::Fragment, ComponentChildren::Array)
        }
        Callee::Direct => ComponentCallee::DirectValue(
            vize_l0::Box::new_in(
                CalleeValue {
                    expression: ExprRef::parse_js_in(&arena, source, span),
                    span,
                },
                &&arena,
            ),
            ComponentChildren::Slots,
        ),
    };
    let mut builder = Builder::new(&arena, source).unwrap();
    builder
        .component_callee(callee, vize_l0::Vec::new_in(&&arena), span, |_, _| {})
        .unwrap();
    let tree = builder.finish().unwrap();
    crate::lower(output, tree.root())
}
fn add(ir: &mut L3Ir<'_>, role: OperandRole, text: &'static str) {
    ir.operands.push(Operand {
        op: OpId::new(0),
        role,
        target: None,
        region: None,
        name: None,
        value: OperandValue {
            kind: ValueKind::Literal,
            native_handler: None,
            text,
            qualifier: "",
            span: Span::new(0, 6),
        },
    });
}
fn duplicate(ir: &mut L3Ir<'_>, role: OperandRole) {
    let operand = *ir
        .operands
        .iter()
        .find(|row| row.op == OpId::new(0) && row.role == role)
        .unwrap();
    ir.operands.push(operand);
}
fn remove(ir: &mut L3Ir<'_>, role: OperandRole) {
    ir.operands
        .retain(|row| row.op != OpId::new(0) || row.role != role);
}
fn rejected(ir: &L3Ir<'_>, message: &str) {
    assert_eq!(
        verify(ir),
        [Violation {
            code: ViolationCode::Operand,
            span: Span::new(0, 6),
            message: message.into()
        }]
    );
}

#[test]
fn all_current_emitted_callee_forms_satisfy_the_exact_header_contract() {
    for kind in [
        Callee::Legacy,
        Callee::Direct,
        Callee::Resolved,
        Callee::Runtime,
    ] {
        let output = Allocator::default();
        let lowered = fixture(&output, kind);
        assert_eq!(verify(&lowered.l3ir), []);
    }
}

#[test]
fn legacy_headers_gain_no_new_policy_or_tag_requirements() {
    let output = Allocator::default();
    let mut lowered = fixture(&output, Callee::Legacy);
    assert!(lowered.l3ir.ops.iter().all(|op| (op.kind as u8) <= 17));
    assert!(
        lowered
            .l3ir
            .operands
            .iter()
            .all(|row| row.role == OperandRole::Tag)
    );
    let before = vize_l3::dump::Page::of(&lowered.l3ir);
    assert_eq!(verify(&lowered.l3ir), []);
    assert_eq!(vize_l3::dump::Page::of(&lowered.l3ir), before);
    // Historical generic validation has no mandatory Tag cardinality. It must
    // not acquire the new resolved-asset requirement through tag-name guesses.
    lowered.l3ir.operands.clear();
    assert_eq!(verify(&lowered.l3ir), []);
}

#[test]
fn new_header_failures_remain_in_operation_page_order_when_rows_are_reordered() {
    let input = Allocator::default();
    let output = Allocator::default();
    let mut builder = Builder::new(&input, "Chosen Fragment").unwrap();
    for (callee, span) in [
        (
            ComponentCallee::ResolvedAssetSlots("Chosen"),
            Span::new(0, 6),
        ),
        (
            ComponentCallee::RuntimeValue(
                ComponentRuntimeValue::Fragment,
                ComponentChildren::Array,
            ),
            Span::new(7, 15),
        ),
    ] {
        builder
            .component_callee(callee, vize_l0::Vec::new_in(&&input), span, |_, _| {})
            .unwrap();
    }
    let tree = builder.finish().unwrap();
    let mut lowered = crate::lower(&output, tree.root());
    assert_eq!(verify(&lowered.l3ir), []);
    lowered
        .l3ir
        .operands
        .retain(|row| row.role != OperandRole::ComponentChildren);
    lowered.l3ir.operands.reverse();
    let errors = verify(&lowered.l3ir);
    assert_eq!(errors, [
        Violation { code: ViolationCode::Operand, span: Span::new(0, 6), message: "component header op#0 requires exactly one component-children operand (found 0)".into() },
        Violation { code: ViolationCode::Operand, span: Span::new(7, 15), message: "component header op#1 requires exactly one component-children operand (found 0)".into() },
    ]);
}

mod malformed;

#[test]
fn a_new_role_in_the_same_graph_does_not_reclassify_legacy_headers() {
    let input = Allocator::default();
    let output = Allocator::default();
    let mut builder = Builder::new(&input, "Chosen Fragment").unwrap();
    for (callee, span) in [
        (ComponentCallee::Asset("Chosen"), Span::new(0, 6)),
        (
            ComponentCallee::RuntimeValue(
                ComponentRuntimeValue::Fragment,
                ComponentChildren::Array,
            ),
            Span::new(7, 15),
        ),
    ] {
        builder
            .component_callee(callee, vize_l0::Vec::new_in(&&input), span, |_, _| {})
            .unwrap();
    }
    let tree = builder.finish().unwrap();
    let mut lowered = crate::lower(&output, tree.root());
    assert_eq!(verify(&lowered.l3ir), []);
    add(&mut lowered.l3ir, OperandRole::Tag, "legacy-duplicate");
    assert_eq!(verify(&lowered.l3ir), []);
    remove(&mut lowered.l3ir, OperandRole::Tag);
    assert_eq!(verify(&lowered.l3ir), []);
}
