//! Native HTML `ui.for` (`v-for`) emission.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::expr::ExprRef;
use vize_ir_l2::op::{ForOp, Op, VueMemoOp};
use vize_shared_lib::ToCompactString;
use vize_shared_lib::id::NodeId;

mod host;
mod keys;

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::buf::Buf;
use super::helper::Helper;
use super::js::{RawJs, expr_source};
use super::prefix::Site;
pub(super) use keys::has_dynamic_item_key;
use keys::{emit_memo_key_compare, item_key_js};

pub(super) fn emit_for<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    for_op: &ForOp<'_>,
    id: Option<NodeId>,
    fragment_key: Option<&str>,
) -> Result<(), EmitError> {
    if let Some(host) = &for_op.host {
        return host::emit_for(cx, for_op, host, id, fragment_key);
    }
    let source_raw = js_source(&for_op.binding.source)?;
    let source_prefixed;
    let source = if cx.prefixing() {
        source_prefixed = cx.prefixed_expr(&for_op.binding.source, Site::Expression)?;
        source_prefixed.as_str()
    } else {
        source_raw.as_str()
    };
    let value = value_alias(&for_op.binding.value)?;
    let key_alias = optional_ident(&for_op.binding.key)?;
    let index_alias = optional_ident(&for_op.binding.index)?;
    // The shipped transform processed the wrapper key and the item's own
    // expressions inside the `v-for` scope; only the source sits outside.
    let prefix_mark = cx.enter_for_scope(for_op, id);
    let result = emit_for_scoped(
        cx,
        for_op,
        id,
        fragment_key,
        source,
        value,
        key_alias,
        index_alias,
    );
    cx.leave_scope(prefix_mark);
    result
}

#[expect(clippy::too_many_arguments, reason = "one slice per v-for alias")]
fn emit_for_scoped<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    for_op: &ForOp<'_>,
    id: Option<NodeId>,
    fragment_key: Option<&str>,
    source: &str,
    value: &str,
    key_alias: Option<&str>,
    index_alias: Option<&str>,
) -> Result<(), EmitError> {
    let value_text = prefixed_alias(cx, value)?;
    let value = value_text.as_deref().unwrap_or(value);
    let key_text = key_alias
        .map(|alias| prefixed_alias(cx, alias))
        .transpose()?
        .flatten();
    let key_alias = key_text.as_deref().or(key_alias);
    let index_text = index_alias
        .map(|alias| prefixed_alias(cx, alias))
        .transpose()?
        .flatten();
    let index_alias = index_text.as_deref().or(index_alias);
    let wrapper = id.and_then(|id| cx.for_wrappers.get(id));
    if let Some(span) = wrapper.and_then(|wrapper| wrapper.runtime_directive) {
        return Err(EmitError::unsupported_at(Reason::TemplateUnwrapShape, span));
    }
    // A host loop body of several nodes renders a keyed fragment per item, as
    // a `<template v-for>` does.
    let host_fragment = for_op.host.as_ref().filter(|_| for_op.region.ops.len() > 1);
    let wrapper_key = match (
        wrapper.and_then(|wrapper| wrapper.key.as_ref()),
        host_fragment,
    ) {
        (Some(key), _) => Some(super::tpl::wrapper_key_js(cx, key)?),
        (None, Some(host)) => host::item_key(cx, host, None, for_op.span)?,
        (None, None) => None,
    };
    // Noted where the key rests: a short key lives inside its string, so
    // its address moves with it.
    if L::RECORDING
        && let (
            Some(text),
            Some(vize_ir_l2::analysis::fragment_facts::FragmentKey::Dynamic { span, .. }),
        ) = (
            wrapper_key.as_deref(),
            wrapper.and_then(|wrapper| wrapper.key.as_ref()),
        )
    {
        let span = crate::targets::dom::artifact::links::attribute_value_span(cx.source, *span);
        cx.buf.note(text, span);
    }
    let wrapper_attrs = wrapper
        .map(|wrapper| wrapper.attributes.as_slice())
        .unwrap_or(&[]);
    let wrapper_class = wrapper.and_then(|wrapper| wrapper.class.as_ref());
    let from_template = wrapper.is_some() || host_fragment.is_some();
    let item_memo = if from_template {
        None
    } else {
        plain_item_memo(&for_op.region.ops)
    };
    // Host loops key every item (`host::item_key`).
    let host_keyed = for_op.host.is_some();
    let (bind_len, keyed) = if from_template {
        (0, wrapper_key.is_some())
    } else {
        match for_op.region.ops.as_slice() {
            [Op::Element(element)] => (
                element.bindings.len(),
                host_keyed || has_dynamic_item_key(&element.bindings),
            ),
            [Op::Component(component)] => (
                component.bindings.len(),
                host_keyed || has_dynamic_item_key(&component.bindings),
            ),
            [Op::Slot(slot)] => (slot.bindings.len(), has_dynamic_item_key(&slot.bindings)),
            [Op::OriginalFor(original)] => {
                return Err(EmitError::original_for_provider_unavailable(original));
            }
            _ => return Err(EmitError::unsupported_at(Reason::ForItemShape, for_op.span)),
        }
    };
    let stable = is_numeric(source);
    let flag = if stable {
        64
    } else if keyed {
        128
    } else {
        256
    };
    let flag_name = match flag {
        64 => "STABLE_FRAGMENT",
        128 => "KEYED_FRAGMENT",
        256 => "UNKEYED_FRAGMENT",
        _ => "FRAGMENT",
    };

    cx.use_open_block();
    cx.use_element_block();
    cx.buf.use_fragment();
    cx.buf.use_render_list();
    // The memo slot this loop may take prints after the whole callback,
    // so its ordering key is the start of the `renderList` construct.
    let construct_start = cx.buf.code.len();
    cx.buf.push_mapped("(", for_op.span.start);
    if !cx.untracked_children {
        cx.buf.push(Buf::open_block_alias());
        cx.buf.push(if stable { "(), " } else { "(true), " });
    }
    let alias = cx.element_block_alias();
    cx.buf.push(alias);
    cx.buf.push("(");
    cx.buf.push(Buf::fragment_alias());
    if let Some(key) = fragment_key {
        cx.buf.push(", { key: ");
        cx.push_noted(key);
        cx.buf.push(" }, ");
    } else {
        cx.buf.push(", null, ");
    }
    cx.buf.push(Buf::render_list_alias());
    cx.buf.push("(");
    cx.push_expr(source, for_op.binding.source.span());
    cx.buf.push(", (");
    cx.buf.push(value);
    if let Some(alias) = key_alias {
        cx.buf.push(", ");
        cx.buf.push(alias);
    }
    if let Some(alias) = index_alias {
        cx.buf.push(", ");
        cx.buf.push(alias);
    }
    if item_memo.is_some() {
        if key_alias.is_none() {
            cx.buf.push(", __");
        }
        if index_alias.is_none() {
            cx.buf.push(", ___");
        }
        cx.buf.push(", _cached");
    }
    cx.buf.push(") => {");
    cx.buf.indent();
    cx.buf.newline();
    if let Some(memo) = item_memo {
        let prev_host_key = core::mem::replace(&mut cx.host_loop_head_key, false);
        let body = emit_memo_body(cx, for_op, id, bind_len, stable, memo);
        cx.host_loop_head_key = prev_host_key;
        body?;
        cx.buf.deindent();
        cx.buf.newline();
        cx.buf.push("}, _cache, ");
        let cache_slot = cx.once_cache_index;
        cx.once_cache_index += 1;
        cx.push_cache_index_at(cache_slot, construct_start);
        cx.buf.push("), ");
        cx.buf.push(flag.to_compact_string().as_str());
        cx.buf.push(" /* ");
        cx.buf.push(flag_name);
        cx.buf.push(" */))");
        return Ok(());
    }
    cx.buf.push("return ");
    let prev_host_key = cx.host_loop_head_key;
    cx.host_loop_head_key =
        !from_template && for_op.host.as_ref().is_some_and(|host| host.key.is_some());
    let prev_in_v_for = cx.in_v_for;
    let prev_conditional_v_for_item = cx.conditional_v_for_item;
    let from_template_if_branch = cx.template_if_for_branch_root;
    let scope_mark = cx.push_scope(id);
    cx.in_v_for = true;
    cx.conditional_v_for_item =
        prev_conditional_v_for_item || (fragment_key.is_some() && !from_template_if_branch);
    let item = if from_template {
        super::tpl::emit_for_template_item(
            cx,
            &for_op.region.ops,
            stable,
            wrapper_key.as_deref(),
            wrapper_attrs,
            wrapper_class,
        )
    } else {
        emit_plain_item(cx, for_op, bind_len, stable)
    };
    cx.host_loop_head_key = prev_host_key;
    cx.conditional_v_for_item = prev_conditional_v_for_item;
    cx.in_v_for = prev_in_v_for;
    cx.pop_scope(scope_mark);
    item?;
    cx.buf.deindent();
    cx.buf.newline();
    cx.buf.push("}), ");
    cx.buf.push(flag.to_compact_string().as_str());
    cx.buf.push(" /* ");
    cx.buf.push(flag_name);
    cx.buf.push(" */))");
    Ok(())
}

fn emit_memo_body<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    for_op: &ForOp<'_>,
    id: Option<NodeId>,
    bind_len: usize,
    stable: bool,
    memo: &VueMemoOp<'_>,
) -> Result<(), EmitError> {
    let deps = super::memo::deps_source(cx, memo)?;
    cx.buf.use_helper(Helper::WithMemo);
    cx.buf.push("const _memo = (");
    cx.push_node_expr(deps.as_str(), memo.value.source(), memo.value.span());
    cx.buf.push(")");
    cx.buf.newline();
    cx.buf.use_helper(Helper::IsMemoSame);
    cx.buf.push("if (_cached && _cached.el && ");
    emit_memo_key_compare(cx, &for_op.region.ops)?;
    cx.buf.push(Helper::IsMemoSame.alias());
    cx.buf.push("(_cached, _memo)) return _cached");
    cx.buf.newline();
    cx.buf.push("const _item = ");
    let prev_in_v_for = cx.in_v_for;
    let prev_conditional_v_for_item = cx.conditional_v_for_item;
    let prev_skip_memo = cx.skip_memo;
    let scope_mark = cx.push_scope(id);
    cx.in_v_for = true;
    cx.conditional_v_for_item = prev_conditional_v_for_item;
    cx.skip_memo = true;
    let item = emit_plain_item(cx, for_op, bind_len, stable);
    cx.skip_memo = prev_skip_memo;
    cx.conditional_v_for_item = prev_conditional_v_for_item;
    cx.in_v_for = prev_in_v_for;
    cx.pop_scope(scope_mark);
    item?;
    cx.buf.newline();
    cx.buf.push("_item.memo = _memo");
    cx.buf.newline();
    cx.buf.push("return _item");
    Ok(())
}

fn emit_plain_item<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    for_op: &ForOp<'_>,
    bind_len: usize,
    stable: bool,
) -> Result<(), EmitError> {
    let id = cx.walk.mint();
    cx.walk.skip(bind_len);
    match for_op.region.ops.as_slice() {
        [Op::Element(element)] => {
            let key = item_key_js(cx, &element.attributes, &element.bindings)?;
            let key = match &for_op.host {
                Some(host) => host::item_key(cx, host, key, for_op.span)?,
                None => key,
            };
            if L::RECORDING {
                keys::note_item_key(
                    cx,
                    for_op.host.as_deref(),
                    &element.bindings,
                    key.as_deref(),
                );
            }
            super::emit_for_item_call(cx, element, id, stable, key.as_deref())
        }
        [Op::Component(component)] => {
            let key = item_key_js(cx, &component.attributes, &component.bindings)?;
            let key = match &for_op.host {
                Some(host) => host::item_key(cx, host, key, for_op.span)?,
                None => key,
            };
            if L::RECORDING {
                keys::note_item_key(
                    cx,
                    for_op.host.as_deref(),
                    &component.bindings,
                    key.as_deref(),
                );
            }
            super::component::emit_for_item(cx, component, id, key.as_deref())
        }
        [Op::Slot(slot)] => super::outlet::emit_outlet(cx, slot, None, false),
        [Op::OriginalFor(original)] => Err(EmitError::original_for_provider_unavailable(original)),
        _ => Err(EmitError::unsupported_at(Reason::ForItemShape, for_op.span)),
    }
}

fn plain_item_memo<'a>(ops: &'a [Op<'a>]) -> Option<&'a VueMemoOp<'a>> {
    match ops {
        [Op::Element(element)] => super::memo::first(&element.bindings),
        [Op::Component(component)] => super::memo::first(&component.bindings),
        _ => None,
    }
}

/// Defaults and computed keys in an alias pattern read the component context;
/// the caller has already entered the scope that keeps the pattern names local.
pub(super) fn prefixed_alias<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    alias: &str,
) -> Result<Option<vize_shared_lib::String>, EmitError> {
    if !cx.prefixing() {
        return Ok(None);
    }
    let erased = cx
        .is_ts
        .then(|| super::prefix::erase_typescript_params(alias))
        .flatten();
    let rewritten = super::for_bindings::rewrite_for_alias_expressions(
        erased.as_deref().unwrap_or(alias),
        |expr| cx.prefixed_text(expr, Site::Expression),
    )?;
    Ok(rewritten.or(erased))
}

pub(super) fn js_source<'a>(expr: &'a ExprRef<'a>) -> Result<RawJs<'a>, EmitError> {
    expr_source(expr, false)
        .ok_or_else(|| EmitError::unsupported_at(Reason::ForSourceNotJs, expr.span()))
}

pub(super) fn value_alias<'a>(expr: &'a ExprRef<'a>) -> Result<&'a str, EmitError> {
    match expr {
        ExprRef::Js(js) if js.source.is_empty() => Ok("_item"),
        ExprRef::Js(js) => Ok(js.source),
        // `{ id = 1 }` is a pattern, not a JS expression; law 5 says
        // emit the authored source verbatim into the callback param.
        ExprRef::Opaque(opaque) if opaque.source.is_empty() => Ok("_item"),
        ExprRef::Opaque(opaque) => Ok(opaque.source),
        _ => Err(EmitError::unsupported_at(
            Reason::ForAliasNotEmittable,
            expr.span(),
        )),
    }
}

pub(super) fn optional_ident<'a>(
    expr: &'a Option<ExprRef<'a>>,
) -> Result<Option<&'a str>, EmitError> {
    match expr {
        None => Ok(None),
        Some(expr) => Ok(Some(value_alias(expr)?)),
    }
}

fn is_numeric(source: &str) -> bool {
    !source.is_empty() && source.chars().all(|c| c.is_ascii_digit())
}
