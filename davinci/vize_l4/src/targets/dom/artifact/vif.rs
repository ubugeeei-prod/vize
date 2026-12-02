//! Native HTML `ui.if` (`v-if` / `v-else-if` / `v-else`) and `ui.and`
//! emission.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l0::id::NodeId;
use vize_l0::{Span, ToCompactString};
use vize_l2::expr::ExprRef;
use vize_l2::op::{AndOp, IfOp, Op, Region};

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::buf::Buf;
use super::prefix::Site;
pub(super) mod keys;

pub(super) fn emit_if<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    if_op: &IfOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    if if_op.branches.is_empty() {
        return Err(EmitError::unsupported_at(
            Reason::IfWithoutBranches,
            if_op.span,
        ));
    }
    if super::once::chain_is_once(cx, if_op, id) {
        return super::once::emit_cached(cx, |cx| emit_chain(cx, if_op, id));
    }
    emit_chain(cx, if_op, id)
}

fn emit_chain<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    if_op: &IfOp<'_>,
    id: Option<NodeId>,
) -> Result<(), EmitError> {
    cx.use_open_block();
    cx.buf.use_create_comment();
    let facts = id.and_then(|id| cx.if_facts.get(id));
    let mut keys = keys::BranchKeys::default();
    for (i, branch) in if_op.branches.iter().enumerate() {
        let allocated = next_if_key(cx);
        if let Some(condition) = &branch.condition {
            if i == 0 {
                cx.buf.push("(");
                emit_condition(cx, condition, branch.span)?;
                cx.buf.push(")");
                cx.buf.indent();
                cx.buf.newline();
                cx.buf.push("? ");
            } else {
                cx.buf.newline();
                cx.buf.push(": (");
                emit_condition(cx, condition, branch.span)?;
                cx.buf.push(")");
                cx.buf.indent();
                cx.buf.newline();
                cx.buf.push("? ");
            }
        } else {
            cx.buf.newline();
            cx.buf.push(": ");
        }
        let key = keys.emit(cx, facts, i, branch, allocated)?;
        if L::RECORDING {
            note_branch_key(cx, facts, i, branch, key.as_str());
        }
        let saved = cx.if_branch_key;
        cx.if_branch_key = 0;
        let from_template = id
            .and_then(|id| cx.wrappers.get(id))
            .and_then(|keys| keys.fragment.get(i).copied())
            .unwrap_or(false);
        if from_template {
            super::tpl::emit_if_template_branch(cx, branch, key.as_str())?;
        } else {
            emit_branch(cx, &branch.region, branch.span, key.as_str())?;
        }
        cx.if_branch_key = saved;
        if branch.condition.is_some() && i > 0 {
            cx.buf.deindent();
        }
    }
    if if_op
        .branches
        .iter()
        .all(|branch| branch.condition.is_some())
    {
        cx.buf.newline();
        cx.buf.push(": ");
        cx.buf.push(Buf::create_comment_alias());
        if cx.development {
            cx.buf.push("(\"v-if\", true)");
        } else {
            cx.buf.push("(\"\", true)");
        }
    }
    cx.buf.deindent();
    Ok(())
}

/// `ui.and`: `(left) && <branch>`. JavaScript evaluates `left` once and
/// yields it when falsy, and the renderer normalizes that value as a child
/// (`0` as text, `false` and `null` as nothing); a truthy `left` yields the
/// region's root, keyed like a one-branch `ui.if`. Kept out of line: template
/// dispatchers never reach it.
#[inline(never)]
pub(super) fn emit_and<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    and: &AndOp<'_>,
) -> Result<(), EmitError> {
    let key = next_if_key(cx).to_compact_string();
    let left = cx.prefixed_expr(&and.left, Site::Expression)?;
    cx.buf.push("(");
    cx.buf.push(left.as_str());
    cx.buf.push(")");
    cx.buf.indent();
    cx.buf.newline();
    cx.buf.push("&& ");
    let saved = cx.if_branch_key;
    cx.if_branch_key = 0;
    let result = emit_branch(cx, &and.region, and.span, key.as_str());
    cx.if_branch_key = saved;
    cx.buf.deindent();
    result
}

/// Note where a branch's dynamic key was authored, for the props object that
/// writes it.
#[cold]
#[inline(never)]
fn note_branch_key<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    facts: Option<&vize_l2::analysis::if_facts::IfAnalysis>,
    index: usize,
    branch: &vize_l2::op::IfBranch<'_>,
    key: &str,
) {
    let Some(branch_key) = facts
        .and_then(|facts| facts.branches.get(index))
        .and_then(Option::as_ref)
    else {
        return;
    };
    let vize_l2::analysis::if_facts::BranchKeyKind::Dynamic { bind_index, .. } = &branch_key.kind
    else {
        return;
    };
    let retained = bind_index.and_then(|index| match branch.region.ops.first() {
        Some(Op::Element(element)) => element.bindings.get(index),
        Some(Op::Component(component)) => component.bindings.get(index),
        _ => None,
    });
    let span = match retained {
        Some(vize_l2::op::BindingOp::Bind(bind)) => bind
            .value
            .map(|value| cx.node_span(value.source(), value.span())),
        _ => None,
    }
    .unwrap_or_else(|| {
        crate::targets::dom::artifact::links::attribute_value_span(cx.source, branch_key.span)
    });
    cx.buf.note(key, span);
}

fn next_if_key<L: DomLinks>(cx: &mut EmitCx<'_, L>) -> u32 {
    let key = cx.if_branch_key;
    cx.if_branch_key = cx.if_branch_key.saturating_add(1);
    key
}

fn emit_condition<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    condition: &ExprRef<'_>,
    branch_span: Span,
) -> Result<(), EmitError> {
    if cx.prefixing() {
        return cx.push_prefixed_decoded_expr(condition, Site::Expression);
    }
    match condition {
        ExprRef::Js(js) => {
            let source = super::js::js_expr_source(js);
            let decoded = source
                .as_str()
                .contains('&')
                .then(|| super::decode_html_attribute_entities(source.as_str()));
            let emitted = decoded
                .as_ref()
                .map_or(source.as_str(), |value| value.as_str());
            if let Some((leading, trailing)) =
                authored_condition_padding(cx.source, branch_span, source.as_str(), js.span)
                    .or_else(|| {
                        authored_condition_quote_padding(cx.source, source.as_str(), js.span)
                    })
                    .or_else(|| {
                        authored_condition_padding(cx.source, branch_span, js.source, js.span)
                    })
                    .or_else(|| authored_condition_quote_padding(cx.source, js.source, js.span))
            {
                cx.push_padded_expr(leading, emitted, trailing, js.span);
            } else {
                cx.push_expr(emitted, js.span);
            }
            Ok(())
        }
        _ => {
            let raw = super::js::parse_rejected_raw_js(condition, false).or_else(|| {
                let ExprRef::Opaque(opaque) = condition else {
                    return None;
                };
                let decoded = super::decode_html_attribute_entities(opaque.source);
                (decoded.as_str() != opaque.source
                    && super::js_comment::source_is_js(decoded.as_str(), opaque.span.start))
                .then(|| super::js::RawJs::Borrowed(opaque.source))
            });
            if let Some(raw) = raw {
                let decoded = raw
                    .as_str()
                    .contains('&')
                    .then(|| super::decode_html_attribute_entities(raw.as_str()));
                let emitted = decoded
                    .as_ref()
                    .map_or(raw.as_str(), |value| value.as_str());
                if let Some((leading, trailing)) = authored_condition_padding(
                    cx.source,
                    branch_span,
                    raw.as_str(),
                    condition.span(),
                ) {
                    cx.push_padded_expr(leading, emitted, trailing, condition.span());
                } else {
                    cx.push_expr(emitted, condition.span());
                }
                Ok(())
            } else {
                Err(EmitError::unsupported_at(
                    Reason::IfConditionNotJs,
                    condition.span(),
                ))
            }
        }
    }
}

fn authored_condition_padding<'a>(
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

fn authored_condition_quote_padding<'a>(
    source: &'a str,
    value: &str,
    value_span: Span,
) -> Option<(&'a str, &'a str)> {
    let value_start = usize::try_from(value_span.start).ok()?;
    let value_end = usize::try_from(value_span.end).ok()?;
    if value_start > value_end
        || value_end > source.len()
        || source.get(value_start..value_end)? != value
    {
        return None;
    }
    let before = source.get(..value_start)?;
    let (quote_pos, &quote) = before
        .as_bytes()
        .iter()
        .enumerate()
        .rfind(|(_, byte)| matches!(**byte, b'\'' | b'"'))?;
    let leading = source.get(quote_pos + 1..value_start)?;
    let after = source.get(value_end..)?;
    let trailing_end = after.as_bytes().iter().position(|byte| *byte == quote)?;
    let trailing = after.get(..trailing_end)?;
    if leading.is_empty() && trailing.is_empty() {
        return None;
    }
    (leading.bytes().all(|byte| byte.is_ascii_whitespace())
        && trailing.bytes().all(|byte| byte.is_ascii_whitespace()))
    .then_some((leading, trailing))
}

fn emit_branch<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    region: &Region<'_>,
    span: Span,
    key: &str,
) -> Result<(), EmitError> {
    match region.ops.as_slice() {
        [Op::Element(element)] => {
            let id = cx.walk.mint();
            cx.walk.skip(element.bindings.len());
            super::emit_if_branch_call(cx, element, key, id)
        }
        [Op::Component(component)] => {
            let _id = cx.walk.mint();
            cx.walk.skip_callee(&component.callee);
            cx.walk.skip(component.bindings.len());
            let previous = cx.template_if_branch_root;
            cx.template_if_branch_root = authored_template_branch(cx, span);
            let result = super::component::emit_if_branch(cx, component, key, _id);
            cx.template_if_branch_root = previous;
            result
        }
        [Op::Slot(slot)] => {
            let _id = cx.walk.mint();
            cx.walk.skip(slot.bindings.len());
            super::outlet::emit_outlet(cx, slot, Some(key), true)
        }
        [Op::For(for_op)] => {
            let id = cx.walk.mint();
            super::emit_for_op(cx, for_op, id, Some(key))
        }
        [Op::OriginalFor(for_op)] => Err(EmitError::original_for_provider_unavailable(for_op)),
        [] => Err(EmitError::unsupported_at(Reason::IfBranchShape, span)),
        // A region with no single root (a conditional, text or several
        // nodes) is one keyed fragment, as Vue wraps a multi-root branch.
        ops => super::tpl::emit_branch_fragment(cx, ops, key, L::at(|| span)),
    }
}

fn authored_template_branch<L: DomLinks>(cx: &EmitCx<'_, L>, span: Span) -> bool {
    let Ok(start) = usize::try_from(span.start) else {
        return false;
    };
    let Ok(end) = usize::try_from(span.end) else {
        return false;
    };
    cx.source
        .get(start..end)
        .is_some_and(|source| source.trim_start().starts_with("<template"))
}
