//! `<slot>` outlet prop emission.
//!
//! Slot outlet spreads intentionally follow the shipped lane's fixed order:
//! first object `v-bind`, then first object `v-on`, then entry props.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::op::{BindOp, BindingOp, DynamicName, OnOp, SlotOp};
use vize_shared_lib::camelize;

use super::buf::Buf;
use super::js::{escape_js_string, is_valid_js_identifier};
use super::prefix::Site;
use super::props::{
    Piece, StaticBindKeyCasing, bind_value, emit_dynamic_bind_pair, pieces, static_bind_key,
};
use super::props_bind::is_emitted_key_bind;
use super::{EmitCx, EmitError};
use super::{UnsupportedReason as Reason, merge, style};

pub(super) fn emit_props<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    slot: &SlotOp<'_>,
    key: Option<&str>,
) -> Result<(), EmitError> {
    if merge::has_object_spread(&slot.bindings) {
        return emit_spread_props(cx, slot, key);
    }
    emit_props_object(cx, slot, key)
}

fn emit_spread_props<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    slot: &SlotOp<'_>,
    key: Option<&str>,
) -> Result<(), EmitError> {
    let bind_spread = first_bind_spread(&slot.bindings);
    let on_spread = first_on_spread(&slot.bindings);
    let has_entries = has_entry_props(slot);
    let needs_merge =
        key.is_some() || has_entries || (bind_spread.is_some() && on_spread.is_some());

    if needs_merge {
        cx.buf.use_merge_props();
        cx.buf.push(Buf::merge_props_alias());
        cx.buf.push("(");
        let mut first = true;
        if let Some(bind) = bind_spread {
            push_spread_separator(cx, &mut first);
            emit_bind_spread_expr(cx, bind)?;
        }
        if let Some(on) = on_spread {
            push_spread_separator(cx, &mut first);
            emit_on_spread_expr(cx, on)?;
        }
        if key.is_some() || has_entries {
            push_spread_separator(cx, &mut first);
            emit_props_object(cx, slot, key)?;
        }
        cx.buf.push(")");
    } else if let Some(bind) = bind_spread {
        cx.buf.use_normalize_props();
        cx.buf.use_guard_reactive_props();
        cx.buf.push(Buf::normalize_props_alias());
        cx.buf.push("(");
        cx.buf.push(Buf::guard_reactive_props_alias());
        cx.buf.push("(");
        emit_bind_spread_expr(cx, bind)?;
        cx.buf.push("))");
    } else if let Some(on) = on_spread {
        emit_on_spread_expr(cx, on)?;
    } else {
        emit_props_object(cx, slot, key)?;
    }
    Ok(())
}

fn has_entry_props(slot: &SlotOp<'_>) -> bool {
    !slot.attributes.is_empty()
        || slot.bindings.iter().any(|binding| match binding {
            BindingOp::Bind(bind) if bind.name.is_none() => false,
            BindingOp::On(on) if on.name.is_none() => false,
            BindingOp::SlotContent(_) | BindingOp::VueCloak(_) => false,
            _ => true,
        })
}

fn first_bind_spread<'a>(bindings: &'a [BindingOp<'a>]) -> Option<&'a BindOp<'a>> {
    bindings.iter().find_map(|binding| match binding {
        BindingOp::Bind(bind) if bind.name.is_none() => Some(&**bind),
        _ => None,
    })
}

fn first_on_spread<'a>(bindings: &'a [BindingOp<'a>]) -> Option<&'a OnOp<'a>> {
    bindings.iter().find_map(|binding| match binding {
        BindingOp::On(on) if on.name.is_none() => Some(&**on),
        _ => None,
    })
}

fn push_spread_separator<L: DomLinks>(cx: &mut EmitCx<'_, L>, first: &mut bool) {
    if !*first {
        cx.buf.push(", ");
    }
    *first = false;
}

fn emit_bind_spread_expr<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    bind: &BindOp<'_>,
) -> Result<(), EmitError> {
    bind_value(bind)?.emit_authored(cx, bind)
}

fn emit_on_spread_expr<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    on: &OnOp<'_>,
) -> Result<(), EmitError> {
    let source = match on.expression() {
        Some(expr) => super::js::expr_source(&expr, false)
            .ok_or_else(|| EmitError::unsupported_at(Reason::ObjectOnHandlerNotJs, expr.span()))?,
        None => {
            return Err(EmitError::unsupported_at(
                Reason::ObjectOnHandlerNotJs,
                on.span,
            ));
        }
    };
    cx.buf.use_to_handlers();
    cx.buf.push(Buf::to_handlers_alias());
    cx.buf.push("(");
    if cx.prefixing()
        && let Some(expr) = on.expression()
    {
        cx.push_prefixed_expr(&expr, Site::Expression)?;
    } else {
        let span = on
            .expression()
            .map_or(crate::targets::dom::artifact::links::UNAUTHORED, |expr| {
                cx.node_span(expr.source(), expr.span())
            });
        cx.push_expr(source.as_str(), span);
    }
    cx.buf.push(", true)");
    Ok(())
}

fn emit_props_object<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    slot: &SlotOp<'_>,
    key: Option<&str>,
) -> Result<(), EmitError> {
    let list = pieces(&slot.attributes, &slot.bindings, false)?;
    cx.buf.push("{");
    let mut first = true;
    if let Some(key) = key {
        cx.buf.push(" key: ");
        cx.push_noted(key);
        first = false;
    }
    for piece in list.iter() {
        if is_object_spread_piece(piece) || is_redundant_key_piece(piece, key) {
            continue;
        }
        push_prop_separator(cx, &mut first);
        match piece {
            // The compatibility codegen links an outlet's bound props, not
            // its static ones.
            Piece::Attr(attr) => {
                push_camel_key(cx, attr.name);
                cx.buf.push(": \"");
                if let Some(value) = attr.value {
                    cx.buf.push(escape_js_string(value).as_str());
                }
                cx.buf.push("\"");
            }
            Piece::Bind(bind) => {
                if !emit_dynamic_bind_pair(cx, bind)? {
                    let value = bind_value(bind)?;
                    let key = static_bind_key(bind, StaticBindKeyCasing::Camelize)?;
                    match bind.name {
                        Some(DynamicName::Static(name)) if L::RECORDING => {
                            push_named_key(cx, key.as_str(), name);
                        }
                        _ => push_key(cx, key.as_str()),
                    }
                    cx.buf.push(": ");
                    if key.as_str() == "class" {
                        cx.buf.use_normalize_class();
                        cx.buf.push(Buf::normalize_class_alias());
                        cx.buf.push("(");
                        value.emit_authored(cx, bind)?;
                        cx.buf.push(")");
                    } else if key.as_str() == "style"
                        && !style::bind_skips_normalize("style", false, false, &value, &cx.scope)
                    {
                        cx.buf.use_normalize_style();
                        cx.buf.push(Buf::normalize_style_alias());
                        cx.buf.push("(");
                        value.emit_authored(cx, bind)?;
                        cx.buf.push(")");
                    } else {
                        value.emit_authored(cx, bind)?;
                    }
                }
            }
            Piece::VueHtml(html) => {
                super::html::emit_pair(cx, html)?;
            }
            Piece::VueText(text) => {
                super::vtext::emit_pair(cx, text)?;
            }
            Piece::On(on) => {
                super::on::emit_on_pair(cx, on, false)?;
            }
            Piece::ModelValue { .. } | Piece::ModelUpdate { .. } | Piece::ModelModifiers { .. } => {
                return Err(EmitError::unsupported_at(
                    Reason::SlotOutletPropKind,
                    piece.span(),
                ));
            }
        }
    }
    if !first {
        cx.buf.push(" ");
    }
    cx.buf.push("}");
    Ok(())
}

fn is_redundant_key_piece(piece: &Piece<'_>, key: Option<&str>) -> bool {
    matches!(piece, Piece::Bind(bind) if is_emitted_key_bind(bind, key))
}

fn is_object_spread_piece(piece: &Piece<'_>) -> bool {
    match piece {
        Piece::Bind(bind) => bind.name.is_none(),
        Piece::On(on) => on.name.is_none(),
        _ => false,
    }
}

fn push_prop_separator<L: DomLinks>(cx: &mut EmitCx<'_, L>, first: &mut bool) {
    if !*first {
        cx.buf.push(",");
    }
    cx.buf.push(" ");
    *first = false;
}

fn push_camel_key<L: DomLinks>(cx: &mut EmitCx<'_, L>, name: &str) {
    let key = camelize(name);
    push_key(cx, key.as_str());
}

/// [`push_key`] generated from the authored name `name`.
#[cold]
#[inline(never)]
fn push_named_key<L: DomLinks>(cx: &mut EmitCx<'_, L>, key: &str, name: &str) {
    let Some(span) = crate::targets::dom::artifact::links::authored_span(cx.source, name) else {
        push_key(cx, key);
        return;
    };
    if is_valid_js_identifier(key) {
        cx.buf.push_named(key, span, name);
    } else {
        cx.buf.push("\"");
        cx.buf
            .push_named(escape_js_string(key).as_str(), span, name);
        cx.buf.push("\"");
    }
}

fn push_key<L: DomLinks>(cx: &mut EmitCx<'_, L>, key: &str) {
    if is_valid_js_identifier(key) {
        cx.buf.push(key);
    } else {
        cx.buf.push("\"");
        cx.buf.push(escape_js_string(key).as_str());
        cx.buf.push("\"");
    }
}
