use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;

use vize_l0::{Span, String, ToCompactString};
use vize_l2::expr::ExprRef;
use vize_l2::op::{DynamicName, ElementOp, ForOp, IfOp, SlotContentOp};

use crate::targets::dom::artifact::buf::Buf;
use crate::targets::dom::artifact::create_slots_walk::{
    SlotTemplateSite, first_slot_template, skip_ops,
};
use crate::targets::dom::artifact::js::{escape_js_string, expr_source};
use crate::targets::dom::artifact::prefix::Site;
use crate::targets::dom::artifact::slots::emit_template_pieces;
use crate::targets::dom::artifact::vfor;
use crate::targets::dom::artifact::{EmitCx, EmitError, UnsupportedReason as Reason};

pub(super) fn emit_if_entry<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    if_op: &IfOp<'_>,
) -> Result<(), EmitError> {
    let id = cx.walk.mint();
    let mut keys = crate::targets::dom::artifact::vif::keys::SlotKeys::new(cx, id, if_op);
    for (i, branch) in if_op.branches.iter().enumerate() {
        keys.observe(cx, id, i, branch)?;
        if i > 0 {
            cx.buf.newline();
            cx.buf.push(": ");
        }
        if let Some(condition) = &branch.condition {
            cx.buf.push("(");
            emit_condition(cx, condition, branch.span)?;
            cx.buf.push(")");
            cx.buf.indent();
            cx.buf.newline();
            cx.buf.push("? ");
        }
        match first_slot_template(&branch.region) {
            Some(site) => {
                skip_ops(cx, site.before);
                emit_slot_object(cx, site.element, site.content, Some(i as u32))?;
                skip_ops(cx, site.after);
            }
            None => {
                skip_ops(cx, &branch.region.ops);
                cx.buf.push("undefined");
            }
        }
        if branch.condition.is_some() {
            cx.buf.deindent();
        }
    }
    if if_op
        .branches
        .last()
        .is_none_or(|branch| branch.condition.is_some())
    {
        cx.buf.newline();
        cx.buf.push(": undefined");
    }
    Ok(())
}

fn emit_condition<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    condition: &ExprRef<'_>,
    branch_span: Span,
) -> Result<(), EmitError> {
    let source = vfor::js_source(condition)?;
    if cx.prefixing() {
        return cx.push_prefixed_expr(condition, Site::Expression);
    }
    if let Some((leading, trailing)) =
        authored_expr_padding(cx.source, branch_span, source.as_str(), condition.span())
    {
        cx.push_padded_expr(leading, source.as_str(), trailing, condition.span());
    } else {
        cx.push_expr(source.as_str(), condition.span());
    }
    Ok(())
}

fn authored_expr_padding<'a>(
    source: &'a str,
    owner_span: Span,
    value: &str,
    value_span: Span,
) -> Option<(&'a str, &'a str)> {
    let attr_start = usize::try_from(owner_span.start).ok()?;
    let attr_end = usize::try_from(owner_span.end).ok()?;
    let value_start = usize::try_from(value_span.start).ok()?;
    let value_end = usize::try_from(value_span.end).ok()?;
    if attr_start > value_start
        || value_start > value_end
        || value_end > attr_end
        || attr_end > source.len()
        || source.get(value_start..value_end)? != value
    {
        return None;
    }
    let before = source.get(attr_start..value_start)?;
    let (quote_pos, &quote) = before
        .as_bytes()
        .iter()
        .enumerate()
        .rfind(|(_, byte)| matches!(**byte, b'\'' | b'"'))?;
    let leading = before.get(quote_pos + 1..)?;
    let after = source.get(value_end..attr_end)?;
    let trailing_end = after
        .as_bytes()
        .iter()
        .position(|byte| *byte == quote)
        .unwrap_or(after.len());
    let trailing = after.get(..trailing_end)?;
    if leading.is_empty() && trailing.is_empty() {
        return None;
    }
    (leading.bytes().all(|byte| byte.is_ascii_whitespace())
        && trailing.bytes().all(|byte| byte.is_ascii_whitespace()))
    .then_some((leading, trailing))
}

pub(super) fn emit_for_entry<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    for_op: &ForOp<'_>,
    site: &SlotTemplateSite<'_>,
) -> Result<(), EmitError> {
    let source_raw = vfor::js_source(&for_op.binding.source)?;
    let source_prefixed;
    let source = if cx.prefixing() {
        source_prefixed = cx.prefixed_expr(&for_op.binding.source, Site::Expression)?;
        source_prefixed.as_str()
    } else {
        source_raw.as_str()
    };
    let value = vfor::value_alias(&for_op.binding.value)?;
    let key = vfor::optional_ident(&for_op.binding.key)?;
    let index = vfor::optional_ident(&for_op.binding.index)?;
    let id = cx.walk.mint();
    let prefix_mark = cx.enter_for_scope(for_op, id);
    let body = emit_loop_body(
        cx,
        site,
        (source, L::at(|| for_op.binding.source.span()), {
            let spans =
                || crate::targets::dom::artifact::links::alias_spans(cx.source, &for_op.binding);
            [
                L::at(|| spans()[0]),
                L::at(|| spans()[1]),
                L::at(|| spans()[2]),
            ]
        }),
        [Some(value), key, index],
    );
    cx.leave_scope(prefix_mark);
    body
}

fn emit_loop_body<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    site: &SlotTemplateSite<'_>,
    (source, source_at, alias_at): (&str, L::At, [L::At; 3]),
    aliases: [Option<&str>; 3],
) -> Result<(), EmitError> {
    let mut texts = [None, None, None];
    for (text, alias) in texts.iter_mut().zip(aliases) {
        if let Some(alias) = alias {
            *text = Some(vfor::prefixed_alias(cx, alias)?);
        }
    }
    cx.buf.use_render_list();
    cx.buf.push(Buf::render_list_alias());
    cx.buf.push("(");
    cx.push_expr_at(source, source_at);
    cx.buf.push(", (");
    let mut first = true;
    for ((text, alias), at) in texts.iter().zip(aliases).zip(alias_at) {
        let (Some(text), Some(alias)) = (text, alias) else {
            continue;
        };
        if !first {
            cx.buf.push(", ");
        }
        first = false;
        match (text, L::span(at)) {
            (Some(prefixed), _) => cx.buf.push(prefixed.as_str()),
            (None, Some(span)) => cx.push_alias(alias, span),
            (None, None) => cx.buf.push(alias),
        }
    }
    cx.buf.push(") => {");
    cx.buf.indent();
    cx.buf.newline();
    cx.buf.push("return ");
    skip_ops(cx, site.before);
    let body = emit_slot_object(cx, site.element, site.content, None);
    skip_ops(cx, site.after);
    body?;
    cx.buf.deindent();
    cx.buf.newline();
    cx.buf.push("})");
    Ok(())
}

pub(super) fn emit_slot_object<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    element: &ElementOp<'_>,
    content: &SlotContentOp<'_>,
    key: Option<u32>,
) -> Result<(), EmitError> {
    let _id = cx.walk.mint();
    cx.walk.skip(element.bindings.len());
    cx.buf.push("{");
    cx.buf.indent();
    cx.buf.newline();
    emit_entry_name(cx, content);
    cx.buf.push(",");
    cx.buf.newline();
    cx.buf.push("fn: ");
    cx.buf.push(Buf::with_ctx_alias());
    cx.buf.push("(");
    emit_params(cx, content)?;
    cx.buf.push(" => [");
    let mut pieces = StdVec::new();
    cx.buf.indent();
    let params = content
        .params
        .as_ref()
        .map(|expr| expr.source())
        .filter(|source| !source.is_empty());
    // `hoist_static_inner` only hoists *inside* a `v-if` branch root, and a
    // conditional slot template's lone component child is that root.
    let branch_root = key.is_some() && lone_branch_root_child(&element.children);
    let previous_branch_root = core::mem::replace(&mut cx.slot_if_branch_root, branch_root);
    let emitted = crate::targets::dom::artifact::outlet::with_slot_params(cx, params, |cx| {
        emit_template_pieces(cx, &element.children, &mut pieces)
    });
    cx.slot_if_branch_root = previous_branch_root;
    emitted?;
    for (i, piece) in pieces.iter().enumerate() {
        if i > 0 {
            cx.buf.push(",");
        }
        cx.buf.newline();
        cx.push_captured(piece);
    }
    cx.buf.deindent();
    cx.buf.newline();
    cx.buf.push("])");
    if let Some(key) = key {
        cx.buf.push(",");
        cx.buf.newline();
        cx.buf.push("key: \"");
        cx.buf.push(key.to_compact_string().as_str());
        cx.buf.push("\"");
    }
    cx.buf.deindent();
    cx.buf.newline();
    cx.buf.push("}");
    Ok(())
}

fn emit_entry_name<L: DomLinks>(cx: &mut EmitCx<'_, L>, content: &SlotContentOp<'_>) {
    cx.buf.push("name: ");
    match &content.name {
        Some(DynamicName::Dynamic(expr)) if cx.prefixing() => {
            let text = cx.prefixed_expr(expr, Site::Expression).unwrap_or_default();
            cx.push_expr(text.as_str(), expr.span());
        }
        Some(DynamicName::Dynamic(expr)) => {
            if let Some(source) = expr_source(expr, false) {
                cx.push_expr(source.as_str(), expr.span());
            } else {
                cx.push_expr(expr.source(), expr.span());
            }
        }
        Some(DynamicName::Static(base)) => {
            cx.buf.push("\"");
            cx.buf
                .push(escape_js_string(&fold_name(base, &content.modifiers)).as_str());
            cx.buf.push("\"");
        }
        None => {
            cx.buf.push("\"");
            cx.buf
                .push(escape_js_string(&fold_name("default", &content.modifiers)).as_str());
            cx.buf.push("\"");
        }
    }
}

fn emit_params<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    content: &SlotContentOp<'_>,
) -> Result<(), EmitError> {
    match &content.params {
        Some(expr) if !expr.source().is_empty() => {
            if cx.strict_slot_params
                && !crate::targets::dom::artifact::prefix::slot_params_syntax_valid(
                    expr.source(),
                    cx.is_ts,
                )
            {
                return Err(EmitError::unsupported(Reason::PrefixExpressionRejected));
            }
            cx.buf.push("(");
            let processed = crate::targets::dom::artifact::prefix::prefix_slot_defaults(
                expr.source(),
                &cx.scope,
            );
            if let Some((leading, trailing)) =
                authored_expr_padding(cx.source, content.span, expr.source(), expr.span())
            {
                cx.buf.push(leading);
                cx.buf.push(processed.as_str());
                cx.buf.push(trailing);
            } else {
                cx.buf.push(processed.as_str());
            }
            cx.buf.push(")");
        }
        _ => cx.buf.push("()"),
    }
    Ok(())
}

fn fold_name(base: &str, modifiers: &[&str]) -> String {
    let mut text = String::from(base);
    for modifier in modifiers {
        text.push('.');
        text.push_str(modifier);
    }
    text
}

/// `if_branch_root`: a slot template wrapping exactly one non-template
/// element or component makes that child the branch root.
fn lone_branch_root_child(region: &vize_l2::op::Region<'_>) -> bool {
    use vize_l2::op::Op;
    let mut children = region
        .ops
        .iter()
        .filter(|op| !crate::targets::dom::artifact::slots::is_whitespace_text(op));
    match (children.next(), children.next()) {
        (Some(Op::Component(_)), None) => true,
        (Some(Op::Element(element)), None) => element.tag != "template",
        _ => false,
    }
}
