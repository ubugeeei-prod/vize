//! Authored JSX array entries remain distinct before runtime normalization.
use super::super::{EmitCx, EmitError, buf::DomLinks};
use vize_l2::op::{Op, Region};

pub(in crate::targets::dom::artifact) fn emit<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    region: &Region<'_>,
) -> Result<(), EmitError> {
    emit_ops::<_, false>(cx, &region.ops).map(|_| ())
}

pub(super) fn emit_slot_prefix<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
) -> Result<usize, EmitError> {
    emit_ops::<_, true>(cx, ops)
}

fn emit_ops<L: DomLinks, const STOP_PROPERTIES: bool>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
) -> Result<usize, EmitError> {
    cx.buf.push("[");
    cx.buf.indent();
    let mut first = true;
    let mut consumed = 0;
    for op in ops {
        if STOP_PROPERTIES && matches!(op, Op::SlotObjectProperties(_)) {
            break;
        }
        consumed += 1;
        if super::super::annotations::skip(cx, op) {
            continue;
        }
        if !first {
            cx.buf.push(",");
        }
        first = false;
        cx.buf.newline();
        match op {
            Op::Text(_) | Op::Interpolation(_) => {
                super::super::children::emit_create_text_vnode(cx, core::slice::from_ref(op))?
            }
            op => super::super::vnode::emit_array_child(cx, op, false, false)?,
        }
    }
    cx.buf.deindent();
    if !first {
        cx.buf.newline();
    }
    cx.buf.push("]");
    Ok(consumed)
}
