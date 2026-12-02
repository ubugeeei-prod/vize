//! Plain values and closures constructed after the direct callee's props.
use super::super::super::{
    EmitCx, EmitError, buf::DomLinks, create_slots_walk, render_expr, vnode,
};
use super::Args;
use vize_l2::op::{ComponentChildren, ComponentOp, Op};

pub(super) fn emit<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    component: &ComponentOp<'_>,
    args: &Args<'_>,
) -> Result<Option<bool>, EmitError> {
    if !cx.lazy_render_children {
        return Ok(None);
    }
    let Some(policy) = component.callee.direct_children_policy() else {
        return Ok(None);
    };
    let children = &component.children;
    if children.ops.is_empty() {
        if policy == ComponentChildren::Slots
            && let Some(spread) = args.spread
        {
            cx.buf.push(", ");
            cx.buf.push(spread.as_str());
        } else if args.emit_flag {
            cx.buf.push(", null");
        }
        create_slots_walk::skip_ops(cx, &children.ops);
        return Ok(Some(false));
    }
    cx.buf.push(", ");
    match policy {
        ComponentChildren::Array => render_expr::children::emit(cx, children)?,
        ComponentChildren::Slots => {
            if args.spread.is_none()
                && matches!(
                    children.ops.as_slice(),
                    [Op::SlotProbeLate(_) | Op::SlotProbeOnce(_) | Op::RenderSlotProbeOnce(_)]
                )
            {
                vnode::emit_array_child(cx, &children.ops[0], false, false)?;
            } else {
                render_expr::slots::emit_plain(cx, children, args.spread)?;
            }
        }
    }
    Ok(Some(true))
}
