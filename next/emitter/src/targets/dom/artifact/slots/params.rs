use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::op::{BindingOp, Region, SlotContentOp};
use vize_shared_lib::Span;

use super::is_slot_template;
use crate::targets::dom::artifact::create_slots_walk::{advance_after_op, slot_content};
use crate::targets::dom::artifact::js::{escape_js_string, is_valid_js_identifier};
use crate::targets::dom::artifact::prefix::Site;
use crate::targets::dom::artifact::{EmitCx, EmitError, UnsupportedReason as Reason};
use vize_ir_l2::analysis::slot_facts::{SlotCarrier, SlotName, SlotParams};
use vize_ir_l2::scope::ScopeOrigin;
use vize_ir_l2::walk::PageWalk;

pub(super) fn emit_slot_key<L: DomLinks>(cx: &mut EmitCx<'_, L>, name: &SlotName) {
    match name {
        SlotName::Static { text, .. } if is_valid_js_identifier(text.as_str()) => {
            cx.buf.push(text.as_str());
        }
        SlotName::Static { text, .. } => {
            cx.buf.push("\"");
            cx.buf.push(escape_js_string(text.as_str()).as_str());
            cx.buf.push("\"");
        }
        SlotName::Dynamic { text } => {
            cx.buf.push("[");
            if cx.prefixing() {
                let text = cx
                    .prefixed_text(text.as_str(), Site::Expression)
                    .unwrap_or_default();
                cx.buf.push(text.as_str());
            } else {
                cx.buf.push(text.as_str());
            }
            cx.buf.push("]");
        }
    }
}

/// [`emit_slot_key`] with the links the compatibility codegen keeps: a
/// `<template>` slot's name to its authored argument, a dynamic name to its
/// expression. The name of a component's own `v-slot` and the implicit
/// default link nothing.
#[cold]
#[inline(never)]
pub(super) fn emit_linked_slot_key<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    name: &SlotName,
    carrier: SlotCarrier,
    content: Option<&SlotContentOp<'_>>,
) {
    let SlotCarrier::Template(_) = carrier else {
        emit_slot_key(cx, name);
        return;
    };
    match name {
        SlotName::Static {
            text,
            origin: ScopeOrigin::Authored { span },
        } => {
            let span = slot_argument(cx.source, *span, text.as_str());
            if is_valid_js_identifier(text.as_str()) {
                cx.buf.push_linked(text.as_str(), span);
            } else {
                cx.buf.push("\"");
                cx.buf
                    .push_linked(escape_js_string(text.as_str()).as_str(), span);
                cx.buf.push("\"");
            }
        }
        SlotName::Dynamic { text } => {
            let span = match content.and_then(|content| content.name.as_ref()) {
                Some(vize_ir_l2::op::DynamicName::Dynamic(expr)) => expr.span(),
                _ => crate::targets::dom::artifact::links::UNAUTHORED,
            };
            cx.buf.push("[");
            if cx.prefixing() {
                let text = cx
                    .prefixed_text(text.as_str(), Site::Expression)
                    .unwrap_or_default();
                cx.push_expr(text.as_str(), span);
            } else {
                cx.push_expr(text.as_str(), span);
            }
            cx.buf.push("]");
        }
        SlotName::Static { .. } => emit_slot_key(cx, name),
    }
}

pub(super) fn group_slot_content<'a>(
    start_walk: &PageWalk,
    children: &'a Region<'a>,
    component_bindings: &'a [BindingOp<'a>],
    carrier: SlotCarrier,
) -> Option<&'a SlotContentOp<'a>> {
    match carrier {
        SlotCarrier::Component => component_bindings.iter().find_map(|binding| match binding {
            BindingOp::SlotContent(content) => Some(&**content),
            _ => None,
        }),
        SlotCarrier::Template(id) => template_slot_content(start_walk, children, id),
        SlotCarrier::Implicit => None,
    }
}

/// The argument naming a slot inside its authored spelling (`#name`,
/// `v-slot:name`).
#[inline]
fn slot_argument(source: &str, span: Span, name: &str) -> Span {
    let at = source
        .get(span.start as usize..span.end as usize)
        .and_then(|spelling| {
            let prefix = if spelling.starts_with("v-slot:") {
                "v-slot:".len()
            } else if spelling.starts_with('#') {
                1
            } else {
                0
            };
            spelling
                .get(prefix..)?
                .find(name)
                .map(|offset| prefix + offset)
        })
        .and_then(|offset| u32::try_from(offset).ok())
        .unwrap_or(0);
    let start = span.start + at;
    Span::new(start, start + u32::try_from(name.len()).unwrap_or(0))
}

/// `_withCtx`, linked to the start of the unit carrying the slot.
#[cold]
#[inline(never)]
pub(super) fn push_slot_function<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    start_walk: &PageWalk,
    children: &Region<'_>,
    carrier: SlotCarrier,
    component_span: Span,
) {
    let alias = crate::targets::dom::artifact::buf::Buf::with_ctx_alias();
    match slot_unit(start_walk, children, carrier, component_span) {
        Some(start) => cx.buf.push_mapped(alias, start),
        None => cx.buf.push(alias),
    }
}

/// Where the unit carrying a slot starts: the component for its own
/// `v-slot`, the `<template>` for a template slot, none for the implicit
/// default.
#[inline]
fn slot_unit(
    start_walk: &PageWalk,
    children: &Region<'_>,
    carrier: SlotCarrier,
    component_span: vize_shared_lib::Span,
) -> Option<u32> {
    match carrier {
        SlotCarrier::Component => Some(component_span.start),
        SlotCarrier::Template(id) => {
            let mut walk = start_walk.clone();
            for op in children.ops.iter() {
                let op_id = walk.mint();
                if op_id == id
                    && let vize_ir_l2::op::Op::Element(element) = op
                {
                    return Some(element.span.start);
                }
                advance_after_op(&mut walk, op);
            }
            None
        }
        SlotCarrier::Implicit => None,
    }
}

fn template_slot_content<'a>(
    start_walk: &PageWalk,
    children: &'a Region<'a>,
    id: Option<vize_shared_lib::id::NodeId>,
) -> Option<&'a SlotContentOp<'a>> {
    let mut walk = start_walk.clone();
    for op in children.ops.iter() {
        let op_id = walk.mint();
        if op_id == id
            && let vize_ir_l2::op::Op::Element(element) = op
            && is_slot_template(element)
        {
            return slot_content(element);
        }
        advance_after_op(&mut walk, op);
    }
    None
}

pub(super) fn emit_slot_params<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    params: &SlotParams,
    content: Option<&SlotContentOp<'_>>,
) -> Result<(), EmitError> {
    match params {
        SlotParams::Absent => cx.buf.push("()"),
        SlotParams::Scoped { text, .. } => {
            if cx.strict_slot_params
                && !crate::targets::dom::artifact::prefix::slot_params_syntax_valid(
                    text.as_str(),
                    cx.is_ts,
                )
            {
                return Err(EmitError::unsupported(Reason::PrefixExpressionRejected));
            }
            cx.buf.push("(");
            let processed = crate::targets::dom::artifact::prefix::prefix_slot_defaults(
                text.as_str(),
                &cx.scope,
            );
            if let Some((leading, trailing)) = content
                .and_then(|content| content.params.as_ref().map(|expr| (content, expr)))
                .and_then(|(content, expr)| {
                    authored_expr_padding(cx.source, content.span, text.as_str(), expr.span())
                })
            {
                cx.buf.push(leading);
                cx.buf.push(processed.as_str());
                cx.buf.push(trailing);
            } else {
                cx.buf.push(processed.as_str());
            }
            cx.buf.push(")");
        }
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
