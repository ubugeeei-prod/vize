//! `ui.bind` value admission for emitter-only JS edge cases.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::expr::{ExprRef, JsExpr};
use vize_ir_l2::op::BindOp;
use vize_shared_lib::Span;

use super::entity::decode_html_entities;
use super::js::{RawJs, js_expr_source};
use super::props_bind;
use super::{EmitCx, EmitError};

pub(super) enum BindValue<'a> {
    Js(&'a JsExpr<'a>),
    RawJs(RawJs<'a>),
}

impl BindValue<'_> {
    pub(super) fn emit<L: DomLinks>(
        &self,
        cx: &mut EmitCx<'_, L>,
        bind: &BindOp<'_>,
    ) -> Result<(), EmitError> {
        if cx.prefixing() {
            return self.emit_prefixed(cx, bind);
        }
        match self {
            Self::Js(js) => cx.push_expr(bind_js_source(js).as_str(), js.span),
            Self::RawJs(source) => cx.push_expr(source.as_str(), value_span(bind)),
        }
        Ok(())
    }

    /// `generate_expression` over the transform-prefixed value.
    fn emit_prefixed<L: DomLinks>(
        &self,
        cx: &mut EmitCx<'_, L>,
        bind: &BindOp<'_>,
    ) -> Result<(), EmitError> {
        let (text, source, span) = match (self, bind.value) {
            (Self::Js(js), _) => (cx.prefixed_bind_js(js)?, js.source, js.span),
            (Self::RawJs(_), Some(expr)) => {
                (cx.prefixed_bind_expr(&expr)?, expr.source(), expr.span())
            }
            (Self::RawJs(source), None) => {
                cx.buf.push(source.as_str());
                return Ok(());
            }
        };
        cx.push_node_expr(text.as_str(), source, span);
        Ok(())
    }

    pub(super) fn emit_authored<L: DomLinks>(
        &self,
        cx: &mut EmitCx<'_, L>,
        bind: &BindOp<'_>,
    ) -> Result<(), EmitError> {
        if cx.prefixing() {
            return self.emit_prefixed(cx, bind);
        }
        // Admission has already retained the AST or safely converted a refused
        // trailing line comment. Layout comes from the original expression's
        // span, never from the converted block comment's byte length.
        let (raw_source, padding, ends_in_line_comment, span) = match self {
            Self::Js(js) => {
                let source = js_expr_source(js);
                let ends_in_line_comment = source.ends_in_line_comment();
                (
                    source,
                    authored_value_padding(cx.source, bind, js.source, js.span),
                    ends_in_line_comment,
                    js.span,
                )
            }
            Self::RawJs(source) => (
                RawJs::Borrowed(source.as_str()),
                bind.value.and_then(|expr| {
                    authored_value_padding(cx.source, bind, expr.source(), expr.span())
                }),
                source.ends_in_line_comment(),
                value_span(bind),
            ),
        };
        let decoded = raw_source
            .as_str()
            .contains('&')
            .then(|| decode_html_entities(raw_source.as_str()));
        let source = decoded.as_deref().unwrap_or_else(|| raw_source.as_str());
        if let Some((leading, trailing)) = padding {
            // Horizontal padding before a line terminator still belongs to the
            // terminal line comment and was trimmed by the existing rewrite.
            // Preserve the terminator and all layout bytes that follow it.
            let trailing = if ends_in_line_comment {
                trailing.trim_start_matches([' ', '\t', '\u{000B}', '\u{000C}'])
            } else {
                trailing
            };
            cx.push_padded_expr(leading, source, trailing, span);
        } else {
            cx.push_expr(source, span);
        }
        Ok(())
    }

    pub(super) const fn js(&self) -> Option<&JsExpr<'_>> {
        match self {
            Self::Js(js) => Some(js),
            Self::RawJs(_) => None,
        }
    }
}

/// The authored range of `bind`'s value, when it has one.
fn value_span(bind: &BindOp<'_>) -> Span {
    bind.value
        .map_or(crate::targets::dom::artifact::links::UNAUTHORED, |expr| {
            expr.span()
        })
}

pub(super) fn bind_js_source<'a>(js: &JsExpr<'a>) -> RawJs<'a> {
    let source = js_expr_source(js);
    if source.as_str().contains('&') {
        RawJs::Owned(decode_html_entities(source.as_str()))
    } else {
        source
    }
}

pub(super) fn bind_value<'a>(bind: &'a BindOp<'a>) -> Result<BindValue<'a>, EmitError> {
    match bind.value {
        Some(ExprRef::Js(js)) => Ok(BindValue::Js(js)),
        Some(expr) => {
            if let Some(raw) = super::js::parse_rejected_raw_js(&expr, true) {
                Ok(BindValue::RawJs(raw))
            } else {
                props_bind::js_value(bind).map(BindValue::Js)
            }
        }
        None => props_bind::js_value(bind).map(BindValue::Js),
    }
}

pub(super) fn authored_value_padding<'a>(
    source: &'a str,
    bind: &BindOp<'_>,
    value: &str,
    value_span: Span,
) -> Option<(&'a str, &'a str)> {
    let attr_start = usize::try_from(bind.span.start).ok()?;
    let attr_end = usize::try_from(bind.span.end).ok()?;
    let value_start = usize::try_from(value_span.start).ok()?;
    let value_end = usize::try_from(value_span.end).ok()?;
    if attr_start > value_start
        || value_start > value_end
        || value_end > attr_end
        || attr_end > source.len()
        || source.get(value_start..value_end)? != value
    {
        return authored_quoted_value_padding(source, attr_start, attr_end);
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

fn authored_quoted_value_padding(
    source: &str,
    attr_start: usize,
    attr_end: usize,
) -> Option<(&str, &str)> {
    if attr_start > attr_end || attr_end > source.len() {
        return None;
    }
    let attr = source.get(attr_start..attr_end)?;
    let (quote_pos, &quote) = attr
        .as_bytes()
        .iter()
        .enumerate()
        .find(|(_, byte)| matches!(**byte, b'\'' | b'"'))?;
    let inner_start = quote_pos + 1;
    let close_rel = attr
        .get(inner_start..)?
        .as_bytes()
        .iter()
        .position(|byte| *byte == quote)?;
    let inner_end = inner_start + close_rel;
    let inner = attr.get(inner_start..inner_end)?;
    let leading_len = inner
        .bytes()
        .position(|byte| !byte.is_ascii_whitespace())
        .unwrap_or(inner.len());
    let trailing_start = inner
        .bytes()
        .rposition(|byte| !byte.is_ascii_whitespace())
        .map_or(inner.len(), |index| index + 1);
    let leading = inner.get(..leading_len)?;
    let trailing = inner.get(trailing_start..)?;
    if leading.is_empty() && trailing.is_empty() {
        return None;
    }
    Some((leading, trailing))
}
