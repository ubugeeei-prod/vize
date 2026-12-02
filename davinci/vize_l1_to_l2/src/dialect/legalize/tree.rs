//! Shared walks over region ops and attached binding lists.

use vize_l2::op::{BindingOp, ComponentCallee, Op};

use vize_l0::Vec;

/// Visit every attached binding list in document order (element,
/// component, slot outlet), then the owned regions.
pub(super) fn map_binding_lists<'a>(
    ops: &mut [Op<'a>],
    visit: &mut impl FnMut(&mut Vec<'a, BindingOp<'a>>, Option<&mut ComponentCallee<'a>>),
) {
    for op in ops.iter_mut() {
        match op {
            Op::Element(element) => {
                visit(&mut element.bindings, None);
                map_binding_lists(&mut element.children.ops, visit);
            }
            Op::Component(component) => {
                visit(&mut component.bindings, Some(&mut component.callee));
                map_binding_lists(&mut component.children.ops, visit);
            }
            Op::Slot(slot) => {
                visit(&mut slot.bindings, None);
                map_binding_lists(&mut slot.fallback.ops, visit);
            }
            Op::If(if_op) => {
                for branch in if_op.branches.iter_mut() {
                    map_binding_lists(&mut branch.region.ops, visit);
                }
            }
            Op::And(and) => map_binding_lists(&mut and.region.ops, visit),
            Op::For(for_op) => for_op
                .regions_mut()
                .for_each(|region| map_binding_lists(&mut region.ops, visit)),
            Op::OriginalFor(for_op) => map_binding_lists(&mut for_op.region.ops, visit),
            Op::RenderExpr(host)
            | Op::RenderSlotProbeOnce(host)
            | Op::DefaultSlotValue(host)
            | Op::SlotObjectProperties(host) => host
                .regions
                .iter_mut()
                .for_each(|part| map_binding_lists(&mut part.region.ops, visit)),
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_) => {}
        }
    }
}
