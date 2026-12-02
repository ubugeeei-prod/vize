use crate::targets::dom::artifact::buf::DomLinks;
use vize_l0::id::NodeId;
use vize_l2::op::{BindingOp, ElementOp, Op};

use super::super::EmitCx;

pub(super) fn has_prop_bindings(bindings: &[BindingOp<'_>]) -> bool {
    bindings.iter().any(|binding| {
        matches!(
            binding,
            BindingOp::Bind(_)
                | BindingOp::On(_)
                | BindingOp::Model(_)
                | BindingOp::VueHtml(_)
                | BindingOp::VueText(_)
        )
    })
}

pub(super) fn has_cloak(bindings: &[BindingOp<'_>]) -> bool {
    bindings
        .iter()
        .any(|binding| matches!(binding, BindingOp::VueCloak(_)))
}

pub(super) fn has_interpolation_descendant(element: &ElementOp<'_>) -> bool {
    region_has_interpolation_descendant(&element.children.ops)
}

fn op_has_interpolation_descendant(op: &Op<'_>) -> bool {
    match op {
        // A falsy `left` renders as a child value.
        Op::Interpolation(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_)
        | Op::RenderExpr(_)
        | Op::RenderSlotProbeOnce(_)
        | Op::DefaultSlotValue(_)
        | Op::SlotObjectProperties(_)
        | Op::And(_) => true,
        Op::Element(element) => has_interpolation_descendant(element),
        Op::Component(component) => region_has_interpolation_descendant(&component.children.ops),
        Op::If(if_op) => if_op
            .branches
            .iter()
            .any(|branch| region_has_interpolation_descendant(&branch.region.ops)),
        Op::For(for_op) => for_op
            .regions()
            .any(|region| region_has_interpolation_descendant(&region.ops)),
        Op::OriginalFor(for_op) => region_has_interpolation_descendant(&for_op.region.ops),
        Op::Slot(slot) => region_has_interpolation_descendant(&slot.fallback.ops),
        Op::Text(_) | Op::Comment(_) => false,
    }
}

fn region_has_interpolation_descendant(ops: &[Op<'_>]) -> bool {
    ops.iter().any(op_has_interpolation_descendant)
}

pub(super) fn has_dynamic_key_binding(element: &ElementOp<'_>) -> bool {
    element.bindings.iter().any(|binding| {
        matches!(
            binding,
            BindingOp::Bind(bind) if super::super::props_bind::is_key_bind_name(bind)
        )
    })
}

pub(super) fn direct_static_children_hoisted<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
) -> bool {
    super::super::vnode_static::should_hoist_static_children(cx, element, id, true, false, false)
}
