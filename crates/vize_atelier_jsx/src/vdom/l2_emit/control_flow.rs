use vize_l2::expr::ExprRef;
use vize_l2::op::{ForOp, IfOp, Op, Region};

use super::region_is_supported;

pub(super) fn if_is_supported(if_op: &IfOp<'_>) -> bool {
    if_is_supported_with(if_op, region_is_supported)
}

pub(super) fn if_is_supported_with(if_op: &IfOp<'_>, check: fn(&Region<'_>) -> bool) -> bool {
    !if_op.branches.is_empty()
        && if_op.branches.iter().all(|branch| {
            branch
                .condition
                .as_ref()
                .is_none_or(expr_is_js_or_raw_emittable)
                && branch_region_is_supported(&branch.region, check)
        })
}

pub(super) fn for_is_supported(for_op: &ForOp<'_>) -> bool {
    for_is_supported_with(for_op, region_is_supported)
}

pub(super) fn for_is_supported_with(for_op: &ForOp<'_>, check: fn(&Region<'_>) -> bool) -> bool {
    // Preserve the exact old authored-callback shape while composing recursion.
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
        && branch_region_is_supported(&for_op.region, check)
}

fn branch_region_is_supported(region: &Region<'_>, check: fn(&Region<'_>) -> bool) -> bool {
    vize_l0::ensure_sufficient_stack(|| match region.ops.as_slice() {
        [Op::Element(_) | Op::Component(_)] => check(region),
        [Op::For(for_op)] => for_is_supported_with(for_op, check),
        [Op::OriginalFor(_)] => false,
        other => value_arm_is_supported(other),
    })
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
        let allocator = vize_l0::Allocator::new();
        let module = vize_l1::markup::tsrx::parse(&allocator, source);
        let lowered = vize_l2::lang::tsrx::lower(&allocator, &module).unwrap();
        let vize_l2::op::Op::Element(root) = &lowered.regions()[0].artifact().root().ops[0] else {
            panic!("element");
        };
        let vize_l2::op::Op::For(iteration) = &root.children.ops[0] else {
            panic!("loop");
        };
        assert!(!super::for_is_supported(iteration));
    }
}
