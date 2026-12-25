//! Static attribute and `ui.bind` pair emission inside a props object.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::op::{Attribute, BindOp};

use super::super::props_bind::{self, StaticBindKeyCasing};
use super::super::{EmitCx, EmitError, props_value, style};
use super::Piece;

pub(super) fn emit_static_pair<L: DomLinks>(cx: &mut EmitCx<'_, L>, attr: &Attribute<'_>) {
    emit_ref_for(cx, attr.name);
    if emit_template_ref_pair(cx, attr) {
        return;
    }
    cx.push_named_key(attr.name, attr.name);
    if cx.boolean_bare_attrs && attr.value.is_none() {
        cx.buf.push(": true");
        return;
    }
    cx.buf.push(": \"");
    if let Some(value) = attr.value {
        cx.push_attr_value(value);
    }
    cx.buf.push("\"");
}

/// [`emit_static_pair`] without links.
#[cold]
#[inline(never)]
pub(in crate::targets::dom::artifact) fn emit_unlinked_static_pair<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    attr: &Attribute<'_>,
) {
    emit_ref_for(cx, attr.name);
    if emit_template_ref_pair(cx, attr) {
        return;
    }
    super::super::js::push_ident_key(cx, attr.name);
    if cx.boolean_bare_attrs && attr.value.is_none() {
        cx.buf.push(": true");
        return;
    }
    cx.buf.push(": \"");
    if let Some(value) = attr.value {
        cx.buf
            .push(super::super::js::escape_js_string(value).as_str());
    }
    cx.buf.push("\"");
}

pub(super) fn emit_bind_pair<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    pieces: &[Piece<'_>],
    bind: &BindOp<'_>,
    skip_normalize: bool,
    is_plain_element: bool,
) -> Result<(), EmitError> {
    if props_bind::emit_dynamic_bind_pair(cx, bind)? {
        return Ok(());
    }
    let raw_name = props_bind::static_bind_name(bind)?;
    let key = props_bind::static_bind_key(bind, StaticBindKeyCasing::Preserve)?;
    let value = props_value::bind_value(bind)?;
    let static_style = static_style_piece(pieces);
    let skip_normalize = skip_normalize
        || style::bind_skips_normalize(
            raw_name,
            is_plain_element,
            static_style.is_some(),
            &value,
            &cx.scope,
        );
    emit_ref_for(cx, key.as_str());
    cx.push_named_key(key.as_str(), raw_name);
    cx.buf.push(": ");
    match raw_name {
        "class" if crate::targets::dom::artifact::props_class::is_runtime_class(cx, pieces) => {
            value.emit_authored(cx, bind)?;
        }
        "class" => match value.js() {
            Some(_) if skip_normalize && !super::pieces_have_static_attr(pieces, "class") => {
                value.emit_authored(cx, bind)?;
            }
            Some(js) => {
                crate::targets::dom::artifact::props_class::emit_class_value(
                    cx,
                    pieces,
                    bind,
                    js,
                    skip_normalize,
                )?;
            }
            None => {
                if !skip_normalize {
                    cx.buf.use_normalize_class();
                    cx.buf
                        .push(crate::targets::dom::artifact::buf::Buf::normalize_class_alias());
                    cx.buf.push("(");
                }
                value.emit(cx, bind)?;
                if !skip_normalize {
                    cx.buf.push(")");
                }
            }
        },
        "style" => match value.js() {
            Some(_) if skip_normalize && static_style.is_none() => {
                value.emit_authored(cx, bind)?;
            }
            Some(js) => style::emit_style_value(cx, static_style, bind, js, skip_normalize)?,
            None => value.emit(cx, bind)?,
        },
        _ => value.emit_authored(cx, bind)?,
    }
    Ok(())
}

/// The inline lane's `ref_key` pair: `ref="name"` naming a writable
/// setup binding becomes `ref_key: "name", ref: name` instead of the
/// attribute's own string value. `ref_for` is already written when this
/// runs, matching the shipped order.
fn emit_template_ref_pair<L: DomLinks>(cx: &mut EmitCx<'_, L>, attr: &Attribute<'_>) -> bool {
    if attr.name != "ref" {
        return false;
    }
    let Some(name) = attr.value.filter(|name| cx.scope.writes_template_ref(name)) else {
        return false;
    };
    cx.buf.push("ref_key: \"");
    cx.buf.push(name);
    cx.buf.push("\", ref: ");
    cx.buf.push(name);
    true
}

fn emit_ref_for<L: DomLinks>(cx: &mut EmitCx<'_, L>, name: &str) {
    if cx.in_v_for && name == "ref" {
        cx.buf.push("ref_for: true, ");
    }
}

fn static_style_piece<'a>(pieces: &'a [Piece<'a>]) -> Option<(&'a Attribute<'a>, &'a str)> {
    pieces.iter().find_map(|piece| match piece {
        Piece::Attr(attr) if attr.name == "style" => Some((*attr, attr.value.unwrap_or(""))),
        _ => None,
    })
}
