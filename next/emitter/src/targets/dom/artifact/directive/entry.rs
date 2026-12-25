//! Runtime-directive entry pieces: authored value padding, `v-show`
//! entries and dynamic arguments.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::op::{DynamicName, VueShowOp};

use super::super::buf::Buf;
use super::super::prefix::Site;
use super::super::{EmitCx, EmitError};

pub(super) fn authored_value_padding<'a>(
    source: &'a str,
    owner_span: vize_shared_lib::Span,
    value: &str,
    value_span: vize_shared_lib::Span,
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

pub(super) fn emit_show_entry<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    show: &VueShowOp<'_>,
) -> Result<(), EmitError> {
    cx.buf.use_v_show();
    cx.buf.push("  [");
    cx.buf.push(Buf::v_show_alias());
    cx.buf.push(", ");
    let source = super::show_value(show)?;
    if cx.prefixing() {
        cx.push_prefixed_expr(&show.value, Site::Expression)?;
    } else if let Some((leading, trailing)) =
        authored_value_padding(cx.source, show.span, source.as_str(), show.value.span())
    {
        cx.push_padded_expr(leading, source.as_str(), trailing, show.value.span());
    } else {
        cx.push_expr(source.as_str(), show.value.span());
    }
    cx.buf.push("]");
    Ok(())
}

pub(super) fn emit_argument<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    argument: DynamicName<'_>,
) -> Result<(), EmitError> {
    match argument {
        DynamicName::Static(name) => {
            cx.push_checked_quoted_name(name);
            Ok(())
        }
        DynamicName::Dynamic(expr) => {
            let source = super::js_expr(expr)?;
            // A directive argument is written, not linked.
            if cx.prefixing() {
                let text = cx.prefixed_expr(&expr, Site::Raw)?;
                cx.buf.push(text.as_str());
                return Ok(());
            }
            cx.buf.push(source.as_str());
            Ok(())
        }
    }
}
