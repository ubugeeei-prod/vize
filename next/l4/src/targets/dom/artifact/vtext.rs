//! `vue.text` realization as the shipped `textContent` prop.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::op::VueTextOp;

use super::UnsupportedReason as Reason;
use super::js::{RawJs, expr_source};
use super::prefix::Site;
use super::{EmitCx, EmitError};

pub(super) fn admit(text: &VueTextOp<'_>) -> Result<(), EmitError> {
    value(text).map(|_| ())
}

pub(super) fn emit_pair<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    text: &VueTextOp<'_>,
) -> Result<(), EmitError> {
    cx.buf.push("textContent: ");
    match (value(text)?, text.value) {
        (Some(_), Some(expr)) if cx.prefixing() => {
            let prefixed = cx.prefixed_expr(&expr, Site::Expression)?;
            super::children::emit_to_display_string(cx, prefixed.as_str(), L::at(|| expr.span()));
        }
        (Some(source), value) => super::children::emit_to_display_string(
            cx,
            source.as_str(),
            L::at(|| {
                value.map_or(crate::targets::dom::artifact::links::UNAUTHORED, |expr| {
                    expr.span()
                })
            }),
        ),
        (None, _) => super::children::emit_to_display_string(cx, "undefined", L::unauthored()),
    }
    Ok(())
}

fn value<'a>(text: &'a VueTextOp<'a>) -> Result<Option<RawJs<'a>>, EmitError> {
    match text.value {
        Some(expr) => expr_source(&expr, false).map(Some).ok_or_else(|| {
            EmitError::unsupported_at(Reason::TextDirectiveExpressionNotJs, expr.span())
        }),
        None => Ok(None),
    }
}
