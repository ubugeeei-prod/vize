pub(super) fn operand_count(bindings: &[l2::BindingOp<'_>]) -> usize {
    bindings.iter().map(|binding| match binding {
        l2::BindingOp::Bind(op) => 3 + op.modifiers.len(),
        l2::BindingOp::On(op) => 3 + op.modifiers.len(),
        l2::BindingOp::VueSync(op) => 3 + op.modifiers.len(),
        l2::BindingOp::Model(op) => 4 + op.attributes.len(),
        l2::BindingOp::SlotContent(op) => 4 + op.modifiers.len(),
        l2::BindingOp::VueDirective(op) => 4 + op.modifiers.len(),
        l2::BindingOp::VueSlotScope(_) => 3,
        l2::BindingOp::VueOnce(_) | l2::BindingOp::VueCloak(_) => 1,
        l2::BindingOp::SlotsObject(_) | l2::BindingOp::VueMemo(_)
        | l2::BindingOp::VueShow(_) | l2::BindingOp::VueHtml(_)
        | l2::BindingOp::VueText(_) | l2::BindingOp::VueCssBind(_) => 2,
    }).sum()
}
