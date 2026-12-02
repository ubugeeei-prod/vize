//! Authored JSX array entries remain distinct before runtime normalization.
use super::super::{EmitCx, EmitError, buf::DomLinks};
use vize_l2::op::{Op, Region};

pub(in crate::targets::dom::artifact) fn emit<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    region: &Region<'_>,
) -> Result<(), EmitError> {
    cx.buf.push("[");
    cx.buf.indent();
    let mut first = true;
    for op in &region.ops {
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
    Ok(())
}
