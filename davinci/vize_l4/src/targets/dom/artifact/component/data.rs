//! Explicit value/asset child policy is independent of template builtin policy.
use super::super::{EmitCx, EmitError, buf::DomLinks};
use vize_l0::id::NodeId;
use vize_l2::{
    analysis::slot_facts::SlotCarrier,
    op::{BindingOp, ComponentChildren, ComponentOp},
};

pub(super) fn applies<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    component: &ComponentOp<'_>,
    id: Option<NodeId>,
) -> bool {
    component.callee.children_policy().is_some()
        && !(component.callee.children_policy() == Some(ComponentChildren::Array)
            && component
                .bindings
                .iter()
                .any(|binding| matches!(binding, BindingOp::SlotsObject(_))))
        && !component.bindings.iter().any(|binding| {
            matches!(
                binding,
                BindingOp::SlotContent(_) | BindingOp::VueSlotScope(_)
            )
        })
        && !id
            .and_then(|id| cx.facts.slot_facts.get(id))
            .is_some_and(|facts| {
                facts
                    .groups
                    .iter()
                    .any(|group| !matches!(group.carrier, SlotCarrier::Implicit))
            })
}

pub(super) fn with_context<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    emit: impl FnOnce(&mut EmitCx<'_, L>) -> Result<(), EmitError>,
) -> Result<(), EmitError> {
    let saved = (
        cx.untracked_children,
        cx.lazy_render_children,
        cx.hoist_static,
        cx.hoist_static_vnodes,
        cx.static_cache,
        cx.cache_handlers,
    );
    cx.untracked_children = true;
    cx.lazy_render_children = true;
    cx.hoist_static = false;
    cx.hoist_static_vnodes = false;
    cx.static_cache = false;
    cx.cache_handlers = false;
    let result = emit(cx);
    (
        cx.untracked_children,
        cx.lazy_render_children,
        cx.hoist_static,
        cx.hoist_static_vnodes,
        cx.static_cache,
        cx.cache_handlers,
    ) = saved;
    result
}
