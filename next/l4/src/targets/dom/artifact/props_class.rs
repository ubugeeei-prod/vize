//! Class prop value emission for static + dynamic class pairs.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::expr::JsExpr;
use vize_ir_l2::op::{BindOp, DynamicName};

use super::js::{escape_js_string, js_expr_source};
use super::props_object::Piece;
use super::props_value::authored_value_padding;
use super::{EmitCx, EmitError};

/// A lone JSX `class` is emitted as authored: `createVNode` normalizes only
/// truthy non-strings, so falsy values must reach `patchClass` unchanged.
pub(super) fn is_runtime_class<L: DomLinks>(cx: &EmitCx<'_, L>, pieces: &[Piece<'_>]) -> bool {
    cx.runtime_class
        && !super::props_object::pieces_have_static_attr(pieces, "class")
        && pieces.iter().any(|piece| match piece {
            Piece::Bind(bind) => matches!(bind.name, Some(DynamicName::Static("class"))),
            _ => false,
        })
}

pub(super) fn emit_class_value<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    pieces: &[Piece<'_>],
    bind: &BindOp<'_>,
    js: &JsExpr<'_>,
    skip_normalize: bool,
) -> Result<(), EmitError> {
    if !skip_normalize {
        cx.buf.use_normalize_class();
        cx.buf.push(super::buf::Buf::normalize_class_alias());
        cx.buf.push("(");
    }
    if let Some(static_class) = static_class_piece(pieces) {
        let before = static_class.span.start <= bind.span.start;
        let source = js_expr_source(js);
        let authored =
            authored_value_padding(cx.source, bind, source.as_str(), js.span).unwrap_or(("", ""));
        cx.buf.push("[");
        if before {
            cx.buf.push("\"");
            cx.buf
                .push(escape_js_string(static_class.value.unwrap_or("")).as_str());
            cx.buf.push("\", ");
            emit_authored_js(cx, js, source.as_str(), authored)?;
        } else {
            emit_authored_js(cx, js, source.as_str(), authored)?;
            cx.buf.push(", \"");
            cx.buf
                .push(escape_js_string(static_class.value.unwrap_or("")).as_str());
            cx.buf.push("\"");
        }
        cx.buf.push("]");
    } else {
        let source = js_expr_source(js);
        let authored =
            authored_value_padding(cx.source, bind, source.as_str(), js.span).unwrap_or(("", ""));
        emit_authored_js(cx, js, source.as_str(), authored)?;
    }
    if !skip_normalize {
        cx.buf.push(")");
    }
    Ok(())
}

fn emit_authored_js<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    js: &JsExpr<'_>,
    source: &str,
    authored: (&str, &str),
) -> Result<(), EmitError> {
    if cx.prefixing() {
        let text = cx.prefixed_bind_js(js)?;
        cx.push_node_expr(text.as_str(), js.source, js.span);
        return Ok(());
    }
    cx.push_padded_expr(authored.0, source, authored.1, js.span);
    Ok(())
}

fn static_class_piece<'a>(pieces: &'a [Piece<'a>]) -> Option<&'a vize_ir_l2::op::Attribute<'a>> {
    pieces.iter().find_map(|piece| match piece {
        Piece::Attr(attr) if attr.name == "class" => Some(*attr),
        _ => None,
    })
}
