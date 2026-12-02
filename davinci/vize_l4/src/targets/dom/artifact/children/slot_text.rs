use crate::targets::dom::artifact::buf::DomLinks;
use vize_l0::id::NodeId;
use vize_l2::expr::{ExprRef, OpaqueReason};
use vize_l2::op::{InterpolationOp, Op};

use super::super::buf::Buf;
use super::super::js::escape_js_string;
use super::super::prefix::Site;
use super::super::{EmitCx, EmitError, UnsupportedReason as Reason};
use super::{
    emit_compound_parts, emit_create_text_vnode, emit_quoted_text, emit_slot_compound_parts,
    emit_to_display_string, is_empty_interpolation,
};

/// Slot default children emit one or more `_createTextVNode`s.
pub(in crate::targets::dom::artifact) fn emit_slot_text_child<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    op: &Op<'_>,
) -> Result<(), EmitError> {
    let Op::Interpolation(interp) = op else {
        if let Op::Text(text) = op {
            emit_slot_plain_text_vnode(cx, text.content, L::at(|| text.span));
            return Ok(());
        }
        return emit_create_text_vnode(cx, core::slice::from_ref(op));
    };
    match interp.expression {
        ExprRef::Js(_) if cx.prefixing() => {
            let text = cx.prefixed_expr(&interp.expression, Site::SlotText)?;
            emit_slot_raw_interpolation(cx, text.as_str(), L::at(|| interp.expression.span()))
        }
        ExprRef::Js(js) => emit_slot_raw_interpolation(cx, js.source, L::at(|| js.span)),
        ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::Compound => {
            let id = cx.walk.mint().ok_or(EmitError::unsupported_at(
                Reason::WalkIdOverflow,
                interp.span,
            ))?;
            let parts = cx
                .texts
                .get(id)
                .ok_or(EmitError::unsupported_at_node(
                    Reason::MissingTextFacts,
                    interp.span,
                    id,
                ))?
                .parts
                .clone();
            emit_slot_compound_parts(cx, &parts, interp.span)
        }
        ExprRef::Opaque(opaque) if is_empty_interpolation(opaque) => {
            emit_create_text_vnode(cx, core::slice::from_ref(op))
        }
        _ if cx.prefixing() => {
            let text = cx.prefixed_expr(&interp.expression, Site::SlotText)?;
            emit_slot_raw_interpolation(cx, text.as_str(), L::at(|| interp.expression.span()))
        }
        _ => {
            if let Some(source) =
                super::super::js::parse_rejected_original_raw_js(&interp.expression, false)
            {
                emit_slot_raw_interpolation(cx, source, L::at(|| interp.expression.span()))
            } else {
                Err(EmitError::unsupported_at(
                    Reason::TextExpressionNotEmittable,
                    interp.expression.span(),
                ))
            }
        }
    }
}

pub(in crate::targets::dom::artifact) fn emit_slot_text_run<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
) -> Result<(), EmitError> {
    if ops.is_empty() {
        return Err(EmitError::unsupported(Reason::EmptyTextRun));
    }
    let has_interp = ops.iter().any(|op| matches!(op, Op::Interpolation(_)));
    cx.buf.use_create_text();
    cx.buf.push(Buf::create_text_alias());
    cx.buf.push("(");
    emit_slot_text_like(cx, ops)?;
    if has_interp {
        cx.buf.push(", 1 /* TEXT */");
    }
    cx.buf.push(")");
    Ok(())
}

fn emit_slot_plain_text_vnode<L: DomLinks>(cx: &mut EmitCx<'_, L>, content: &str, at: L::At) {
    let _id = cx.walk.mint();
    cx.buf.use_create_text();
    cx.buf.push(Buf::create_text_alias());
    cx.buf.push("(\"");
    cx.buf
        .push_linked_at(escape_js_string(content).as_str(), at);
    cx.buf.push("\")");
}

fn emit_slot_text_like<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
) -> Result<(), EmitError> {
    for (i, op) in ops.iter().enumerate() {
        let id = cx.walk.mint();
        if i > 0 {
            cx.buf.push(" + ");
        }
        match op {
            Op::Text(text) => emit_quoted_text(cx, text.content, L::at(|| text.span)),
            Op::Interpolation(interp) => emit_slot_interpolation(cx, interp, id)?,
            Op::OriginalFor(for_op) => {
                return Err(EmitError::original_for_provider_unavailable(for_op));
            }
            Op::Element(_)
            | Op::Component(_)
            | Op::RenderExpr(_)
            | Op::RenderSlotProbeOnce(_)
            | Op::DefaultSlotValue(_)
            | Op::SlotObjectProperties(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_)
            | Op::If(_)
            | Op::And(_)
            | Op::For(_)
            | Op::Slot(_) => {
                return Err(EmitError::unsupported_op(
                    Reason::TextRunContainsNonText,
                    op,
                ));
            }
        }
    }
    Ok(())
}

fn emit_slot_interpolation<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    interp: &InterpolationOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    match interp.expression {
        ExprRef::Js(_) if cx.prefixing() => {
            let text = cx.prefixed_expr(&interp.expression, Site::SlotText)?;
            emit_to_display_string(cx, text.as_str(), L::at(|| interp.expression.span()));
            Ok(())
        }
        ExprRef::Js(js) => {
            emit_to_display_string(cx, js.source, L::at(|| js.span));
            Ok(())
        }
        ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::Compound => {
            let id = id.ok_or(EmitError::unsupported_at(
                Reason::WalkIdOverflow,
                interp.span,
            ))?;
            let facts = cx.texts.get(id).ok_or(EmitError::unsupported_at_node(
                Reason::MissingTextFacts,
                interp.span,
                id,
            ))?;
            emit_compound_parts(cx, &facts.parts, interp.span, Site::SlotText)
        }
        ExprRef::Opaque(opaque) if is_empty_interpolation(opaque) => {
            emit_to_display_string(cx, "", L::unauthored());
            Ok(())
        }
        _ if cx.prefixing() => {
            let text = cx.prefixed_expr(&interp.expression, Site::SlotText)?;
            emit_to_display_string(cx, text.as_str(), L::at(|| interp.expression.span()));
            Ok(())
        }
        _ => {
            if let Some(source) =
                super::super::js::parse_rejected_original_raw_js(&interp.expression, false)
            {
                emit_to_display_string(cx, source, L::at(|| interp.expression.span()));
                Ok(())
            } else {
                Err(EmitError::unsupported_at(
                    Reason::TextExpressionNotEmittable,
                    interp.expression.span(),
                ))
            }
        }
    }
}

fn emit_slot_raw_interpolation<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    source: &str,
    at: L::At,
) -> Result<(), EmitError> {
    let _id = cx.walk.mint();
    cx.buf.use_create_text();
    cx.buf.push(Buf::create_text_alias());
    cx.buf.push("(");
    emit_to_display_string(cx, source, at);
    cx.buf.push(", 1 /* TEXT */)");
    Ok(())
}
