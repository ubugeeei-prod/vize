use vize_ir_l2::expr::ExprRef;
use vize_ir_l2::op::{ForOp, IfBranch, IfOp, Op, Region};

use super::{
    component_is_supported, element_bindings_are_supported, has_slot_content, region_is_supported,
    slot_template_is_supported,
};

pub(super) fn if_is_supported(if_op: &IfOp<'_>) -> bool {
    !if_op.branches.is_empty() && if_op.branches.iter().all(if_branch_is_supported)
}

fn if_branch_is_supported(branch: &IfBranch<'_>) -> bool {
    branch
        .condition
        .as_ref()
        .is_none_or(expr_is_js_or_raw_emittable)
        && branch_region_is_supported(&branch.region)
}

pub(super) fn for_is_supported(for_op: &ForOp<'_>) -> bool {
    // This compatibility admission describes authored JSX callbacks only.
    for_op.host.is_none()
        && matches!(&for_op.binding.source, ExprRef::Js(_))
        && expr_is_js_or_raw_emittable(&for_op.binding.value)
        && for_op
            .binding
            .key
            .as_ref()
            .is_none_or(expr_is_js_or_raw_emittable)
        && for_op
            .binding
            .index
            .as_ref()
            .is_none_or(expr_is_js_or_raw_emittable)
        && branch_region_is_supported(&for_op.region)
}

fn branch_region_is_supported(region: &Region<'_>) -> bool {
    match region.ops.as_slice() {
        [Op::Element(element)] => {
            if element.tag == "template" && has_slot_content(&element.bindings) {
                return slot_template_is_supported(element);
            }
            element_bindings_are_supported(element) && region_is_supported(&element.children)
        }
        [Op::Component(component)] => component_is_supported(component),
        [Op::For(for_op)] => for_is_supported(for_op),
        [Op::OriginalFor(_)] => false,
        other => value_arm_is_supported(other),
    }
}

/// A value arm: the keyed text fragment `<template v-if>` renders. Kept out
/// of line so the element arms' dispatch stays as it was.
#[cold]
#[inline(never)]
fn value_arm_is_supported(ops: &[Op<'_>]) -> bool {
    matches!(ops, [Op::Interpolation(text)] if expr_is_js_or_raw_emittable(&text.expression)
        && !text.expression.source().contains('&'))
}

fn expr_is_js_or_raw_emittable(expr: &ExprRef<'_>) -> bool {
    matches!(expr, ExprRef::Js(_) | ExprRef::Opaque(_))
}

#[cfg(test)]
mod tests {
    #[test]
    fn host_empty_is_not_admitted_as_an_authored_jsx_callback() {
        let source = include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/tsrx/mount/empty-consumers.tsrx"
        ));
        let allocator = vize_shared_lib::Allocator::new();
        let module = vize_ir_l1::markup::tsrx::parse(&allocator, source);
        let lowered = vize_ir_l2::lang::tsrx::lower(&allocator, &module).unwrap();
        let vize_ir_l2::op::Op::Element(root) = &lowered.regions()[0].artifact().root().ops[0]
        else {
            panic!("element");
        };
        let vize_ir_l2::op::Op::For(iteration) = &root.children.ops[0] else {
            panic!("loop");
        };
        assert!(!super::for_is_supported(iteration));
    }
}
