//! The structural-op forwarders `vif` / `vfor` / `tpl` call by name.
//!
//! They keep the shape those modules expect while the real emitters live
//! beside their own passes; split out of `emit.rs` under the 350-line
//! source budget.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::op::{ElementOp, ForOp, IfOp};
use vize_shared_lib::id::NodeId;

use super::{EmitCx, EmitError, vfor, vfor_item, vif, vnode};

pub(super) fn emit_if_op<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    if_op: &IfOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    vif::emit_if(cx, if_op, id)
}

pub(super) fn emit_if_branch_call<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    key: &str,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    vnode::emit_if_branch_element(cx, element, key, id)
}

pub(super) fn emit_for_op<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    for_op: &ForOp<'_>,
    id: Option<NodeId>,
    fragment_key: Option<&str>,
) -> Result<(), EmitError> {
    vfor::emit_for(cx, for_op, id, fragment_key)
}

pub(super) fn emit_for_item_call<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    id: Option<NodeId>,
    stable: bool,
    key: Option<&str>,
) -> Result<(), EmitError> {
    vfor_item::emit_element(cx, element, id, stable, key)
}
