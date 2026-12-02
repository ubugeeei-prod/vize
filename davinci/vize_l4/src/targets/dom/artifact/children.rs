//! Text and interpolation children.

mod slot_compound;
mod slot_text;

use crate::targets::dom::artifact::buf::DomLinks;
pub(super) use slot_compound::emit_slot_compound_parts;
pub(super) use slot_text::{emit_slot_text_child, emit_slot_text_run};
use vize_l0::Span;
use vize_l0::id::NodeId;
use vize_l2::analysis::text_facts::TextPart;
use vize_l2::expr::{ExprRef, JsExpr, OpaqueReason};
use vize_l2::op::{CommentOp, InterpolationOp, Op, Region};

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::buf::Buf;
use super::js::escape_js_string;
use super::prefix::Site;

pub(super) fn emit_text_like<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
) -> Result<(), EmitError> {
    let mut first = true;
    for op in ops {
        if super::annotations::skip(cx, op) {
            continue;
        }
        let id = cx.walk.mint();
        if !first {
            cx.buf.push(" + ");
        }
        first = false;
        match op {
            Op::Text(text) => emit_quoted_text(cx, text.content, L::at(|| text.span)),
            Op::Interpolation(interp) => emit_interpolation(cx, interp, id)?,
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

pub(super) fn children_need_text_flag<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    children: &Region<'_>,
) -> bool {
    if cx.lazy_render_children {
        return false;
    }
    let ops = &children.ops;
    if ops.is_empty() {
        return false;
    }
    let mut any_interp = false;
    let mut all_constant = true;
    // The children have not been walked yet, so their ids come from a
    // clone: a text-run op mints exactly one and carries no bindings or
    // children of its own.
    let mut walk = cx.walk.clone();
    for op in ops.iter() {
        let id = walk.mint();
        match op {
            Op::Interpolation(interp) => {
                any_interp = true;
                all_constant &= interpolation_is_constant(cx, interp, id);
            }
            Op::Text(_) => {}
            Op::Comment(_) => return false,
            _ => return false,
        }
    }
    // `is_constant_interpolation`: text made only of `LiteralConst` /
    // `SetupConst` reads never updates, so it carries no TEXT flag. Only
    // an inlined render function ever sees such a bare name — everywhere
    // else the transform has already written `$setup.` in front of it.
    any_interp && !all_constant
}

/// `is_constant_interpolation` over one interpolation op. The shipped
/// lane asks it of every interpolation *child* of the element; L2 folds
/// a text run into a single compound op, so the compound shape answers
/// per dynamic part instead of over the joined source, which never
/// names a binding.
fn interpolation_is_constant<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    interp: &InterpolationOp<'_>,
    id: Option<NodeId>,
) -> bool {
    if !matches!(
        interp.expression,
        ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::Compound
    ) {
        return cx.reads_constant_binding(&interp.expression);
    }
    let Some(facts) = id.and_then(|id| cx.texts.get(id)) else {
        return false;
    };
    facts
        .parts
        .iter()
        .filter(|part| part.dynamic)
        .all(|part| cx.reads_constant_binding_name(part.text.as_str().trim()))
}

pub(super) fn emit_interpolation<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    interp: &InterpolationOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    if interp.raw_html {
        return emit_raw_html_interpolation(cx, interp, Site::Expression);
    }
    match interp.expression {
        ExprRef::Js(js) if cx.prefixing() => {
            emit_prefixed_to_display_string(cx, js, Site::Expression)
        }
        ExprRef::Js(js) => {
            emit_js_to_display_string(cx, js);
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
            emit_compound_parts(cx, &facts.parts, interp.span, Site::Expression)
        }
        ExprRef::Opaque(opaque) if is_empty_interpolation(opaque) => {
            emit_to_display_string(cx, "", L::unauthored());
            Ok(())
        }
        _ if cx.prefixing() => {
            let text = cx.prefixed_expr(&interp.expression, Site::Expression)?;
            emit_to_display_string(cx, text.as_str(), L::at(|| interp.expression.span()));
            Ok(())
        }
        _ => emit_raw_interpolation_or_refuse(cx, interp.expression),
    }
}

pub(super) fn emit_raw_html_interpolation<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    interp: &InterpolationOp<'_>,
    site: Site,
) -> Result<(), EmitError> {
    if cx.prefixing() {
        let text = cx.prefixed_expr(&interp.expression, site)?;
        cx.buf.push(text.as_str());
        return Ok(());
    }
    let raw = super::js::expr_source(&interp.expression, false).ok_or_else(|| {
        EmitError::unsupported_at(Reason::TextExpressionNotEmittable, interp.expression.span())
    })?;
    cx.buf.push(raw.as_str());
    Ok(())
}

pub(super) fn emit_child_value<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    child: &InterpolationOp<'_>,
) -> Result<(), EmitError> {
    let expression = cx.prefixed_expr(&child.expression, Site::Expression)?;
    let grouped = matches!(child.expression, ExprRef::Js(js)
        if matches!(js.ast.get_inner_expression(), oxc_ast::ast::Expression::SequenceExpression(_)));
    if grouped {
        cx.buf.push("(");
    }
    cx.buf.push(expression.as_str());
    if grouped {
        cx.buf.push(")");
    }
    Ok(())
}

/// `_toDisplayString(<prefixed>)` — the `prefix_identifiers` spelling of
/// [`emit_js_to_display_string`].
pub(super) fn emit_prefixed_to_display_string<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    js: &JsExpr<'_>,
    site: Site,
) -> Result<(), EmitError> {
    let text = cx.prefixed_js(js, site)?;
    emit_to_display_string(cx, text.as_str(), L::at(|| js.span));
    Ok(())
}

/// One compound part as the shipped codegen consumed it (a dynamic part
/// is an interpolation the transform prefixed on its own).
pub(super) fn emit_dynamic_part<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    text: &str,
    at: L::At,
    raw_html: bool,
    site: Site,
) -> Result<(), EmitError> {
    // A part spans its whole `{{ }}`; the link goes to the expression inside.
    let source = cx.source;
    let at = match L::span(at) {
        Some(span) => {
            L::at(|| crate::targets::dom::artifact::links::interpolation_content(source, span))
        }
        None => at,
    };
    if cx.prefixing() {
        let text = cx.prefixed_text(text, site)?;
        if raw_html {
            cx.push_expr_at(text.as_str(), at);
        } else {
            emit_to_display_string(cx, text.as_str(), at);
        }
    } else if raw_html {
        cx.push_expr_at(text, at);
    } else {
        emit_to_display_string(cx, text, at);
    }
    Ok(())
}

pub(super) fn is_empty_interpolation(expr: &vize_l2::expr::OpaqueExpr<'_>) -> bool {
    expr.reason == OpaqueReason::ParseRejected && expr.source.is_empty()
}

pub(super) fn emit_compound_parts<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    parts: &[TextPart],
    span: Span,
    site: Site,
) -> Result<(), EmitError> {
    if parts.is_empty() {
        return Err(EmitError::unsupported_at(Reason::EmptyCompoundText, span));
    }
    for (i, part) in parts.iter().enumerate() {
        if i > 0 {
            cx.buf.push(" + ");
        }
        if part.dynamic {
            emit_dynamic_part(
                cx,
                part.text.as_str(),
                L::at(|| part.span),
                part.raw_html,
                site,
            )?;
        } else {
            emit_quoted_text(cx, part.text.as_str(), L::at(|| part.span));
        }
    }
    Ok(())
}

pub(super) fn emit_quoted_text<L: DomLinks>(cx: &mut EmitCx<'_, L>, content: &str, at: L::At) {
    cx.buf.push("\"");
    cx.buf
        .push_linked_at(escape_js_string(content).as_str(), at);
    cx.buf.push("\"");
}

/// `_toDisplayString(source)`, where `source` is the emitted text of the
/// expression authored `at`.
pub(super) fn emit_to_display_string<L: DomLinks>(cx: &mut EmitCx<'_, L>, source: &str, at: L::At) {
    cx.buf.use_to_display_string();
    cx.buf.push(Buf::to_display_string_alias());
    cx.buf.push("(");
    // The HTML parser decodes entities inside `{{ }}` before the expression
    // is JavaScript. L2 still holds the authored text, so decode at the
    // display-string boundary. `_toDisplayString('&nbsp;')` would render the
    // letters, not a non-breaking space.
    if source.contains('&') {
        cx.push_expr_at(super::decode_html_entities(source).as_str(), at);
    } else {
        cx.push_expr_at(source, at);
    }
    cx.buf.push(")");
}

pub(super) fn emit_js_to_display_string<L: DomLinks>(cx: &mut EmitCx<'_, L>, js: &JsExpr<'_>) {
    emit_to_display_string(
        cx,
        super::js::js_expr_source(js).as_str(),
        L::at(|| js.span),
    );
}

/// Static `_createTextVNode("…")` with no walk mint (compound fallback
/// parts already minted their interpolation op).
pub(super) fn emit_plain_text_vnode<L: DomLinks>(cx: &mut EmitCx<'_, L>, content: &str, at: L::At) {
    cx.buf.use_create_text();
    cx.buf.push(Buf::create_text_alias());
    if content == " " {
        cx.buf.push("()");
        return;
    }
    cx.buf.push("(\"");
    cx.buf
        .push_linked_at(escape_js_string(content).as_str(), at);
    cx.buf.push("\")");
}

pub(super) fn emit_comment_vnode<L: DomLinks>(cx: &mut EmitCx<'_, L>, comment: &CommentOp<'_>) {
    cx.buf.use_create_comment();
    cx.buf.push(Buf::create_comment_alias());
    cx.buf.push("(\"");
    cx.buf
        .push_linked(escape_js_string(comment.content).as_str(), comment.span);
    cx.buf.push("\")");
}

/// Array-form text run: `_createTextVNode(...)`, matching
/// `codegen/children.rs`'s consecutive-run grouping.
pub(super) fn emit_create_text_vnode<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
) -> Result<(), EmitError> {
    if ops.is_empty() {
        return Err(EmitError::unsupported(Reason::EmptyTextRun));
    }
    let has_interp = ops.iter().any(|op| matches!(op, Op::Interpolation(_)));
    let is_single_space = !has_interp && matches!(ops, [Op::Text(text)] if text.content == " ");
    cx.buf.use_create_text();
    cx.buf.push(Buf::create_text_alias());
    if is_single_space {
        let _id = cx.walk.mint();
        cx.buf.push("()");
        return Ok(());
    }
    cx.buf.push("(");
    emit_text_like(cx, ops)?;
    if has_interp {
        cx.buf.push(", 1 /* TEXT */");
    }
    cx.buf.push(")");
    Ok(())
}

pub(super) fn emit_raw_interpolation_or_refuse<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    expression: ExprRef<'_>,
) -> Result<(), EmitError> {
    if let Some(raw) = super::js::parse_rejected_raw_js(&expression, false) {
        emit_to_display_string(cx, raw.as_str(), L::at(|| expression.span()));
        Ok(())
    } else {
        Err(EmitError::unsupported_at(
            Reason::TextExpressionNotEmittable,
            expression.span(),
        ))
    }
}
