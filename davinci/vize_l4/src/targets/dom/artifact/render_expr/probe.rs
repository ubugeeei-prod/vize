//! Explicit late and captured-once slot values, without a shared mutable temp.
use super::super::{EmitCx, EmitError, buf::DomLinks, prefix::Site};
use vize_l2::op::{InterpolationOp, RenderExprOp};

pub(in crate::targets::dom::artifact) fn late<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    value: &InterpolationOp<'_>,
) -> Result<(), EmitError> {
    let alias = cx.buf.slot_probe_alias();
    cx.buf.push(alias.as_str());
    cx.buf.push("(");
    emit_value(cx, value)?;
    cx.buf.push(") ? ");
    emit_value(cx, value)?;
    cx.buf.push(" : { default: () => [");
    emit_value(cx, value)?;
    cx.buf.push("] }");
    Ok(())
}

pub(in crate::targets::dom::artifact) fn once<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    value: &InterpolationOp<'_>,
) -> Result<(), EmitError> {
    capture(cx, |cx| emit_value(cx, value))
}

pub(in crate::targets::dom::artifact) fn render_once<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    value: &RenderExprOp<'_>,
) -> Result<(), EmitError> {
    capture(cx, |cx| super::emit(cx, value))
}

fn capture<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    emit: impl FnOnce(&mut EmitCx<'_, L>) -> Result<(), EmitError>,
) -> Result<(), EmitError> {
    let alias = cx.buf.slot_probe_alias();
    cx.buf.push("((_slotValue) => ");
    cx.buf.push(alias.as_str());
    cx.buf
        .push("(_slotValue) ? _slotValue : { default: () => [_slotValue] })(");
    // Authored JS stays outside the generated arrow's lexical environment.
    emit(cx)?;
    cx.buf.push(")");
    Ok(())
}

fn emit_value<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    value: &InterpolationOp<'_>,
) -> Result<(), EmitError> {
    cx.buf.push("(");
    cx.push_prefixed_expr(&value.expression, Site::Expression)?;
    // A retained trailing line comment cannot consume the generated delimiter.
    cx.buf.push("\n)");
    Ok(())
}
