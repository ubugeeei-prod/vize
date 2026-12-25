//! Static child vnode hoist gates for native element emission.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::op::{ElementOp, Namespace, Op};
use vize_shared_lib::ensure_sufficient_stack;
use vize_shared_lib::id::NodeId;

use super::EmitCx;
use vize_ir_l2::analysis::static_facts::StaticLevel;

pub(super) fn should_hoist_static_children<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
    allow_hoist: bool,
    branch_root: bool,
    for_item: bool,
) -> bool {
    if !cx.hoist_static {
        return false;
    }
    if cx.conditional_v_for_item {
        return false;
    }
    let requested =
        cx.hoist_static_vnodes || (allow_hoist && (branch_root || !element.bindings.is_empty()));
    if !requested {
        return false;
    }
    if branch_root || for_item {
        return true;
    }
    id.and_then(|id| cx.facts.static_facts.get(id))
        .is_some_and(|fact| fact.level == StaticLevel::NotStatic)
}

pub(super) fn can_whole_hoist_static_element(element: &ElementOp<'_>, is_ts: bool) -> bool {
    ensure_sufficient_stack(|| can_whole_hoist_static_element_guarded(element, is_ts))
}

fn can_whole_hoist_static_element_guarded(element: &ElementOp<'_>, is_ts: bool) -> bool {
    if element.namespace != Namespace::Html && element.tag == "svg" && !element.bindings.is_empty()
    {
        return false;
    }
    super::props_static::static_vnode_surface_can_hoist(
        &element.attributes,
        &element.bindings,
        is_ts,
    ) && element
        .children
        .ops
        .iter()
        .all(|op| can_whole_hoist_static_child(op, is_ts))
}

fn can_whole_hoist_static_child(op: &Op<'_>, is_ts: bool) -> bool {
    match op {
        Op::Text(_) => true,
        Op::Element(element) => {
            ensure_sufficient_stack(|| can_whole_hoist_static_element(element, is_ts))
        }
        _ => false,
    }
}
