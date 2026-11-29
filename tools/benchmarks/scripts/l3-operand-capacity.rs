use vize_l0::ensure_sufficient_stack;
use vize_l2::op as l2;

pub(super) fn operand_count(region: &l2::Region<'_>) -> usize {
    ensure_sufficient_stack(|| {
        region.ops.iter().map(|op| match op {
            l2::Op::Element(op) => 2 + op.attributes.len()
                + super::binding_operands::operand_count(&op.bindings)
                + operand_count(&op.children),
            l2::Op::Component(op) => 1 + op.attributes.len()
                + super::binding_operands::operand_count(&op.bindings)
                + operand_count(&op.children),
            l2::Op::Text(_) | l2::Op::Interpolation(_) | l2::Op::ChildValue(_) | l2::Op::Comment(_) => 1,
            l2::Op::If(op) => op.branches.iter().map(|branch| 1 + operand_count(&branch.region)).sum(),
            l2::Op::For(op) => 4 + op.regions().map(operand_count).sum::<usize>(),
            l2::Op::And(op) => operand_count(&op.region),
            l2::Op::OriginalFor(op) => operand_count(&op.region),
            l2::Op::Slot(op) => 1 + op.attributes.len()
                + super::binding_operands::operand_count(&op.bindings)
                + operand_count(&op.fallback),
        }).sum()
    })
}
