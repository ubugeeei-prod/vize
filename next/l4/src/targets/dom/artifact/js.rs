//! JS-string escaping and raw expression helpers copied because this crate
//! cannot depend on `vize_atelier_core`; byte-identical output is the P2-11 bar.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_ir_l2::expr::{ExprRef, JsExpr, OpaqueExpr, OpaqueReason};
use vize_shared_lib::general::quoted_name::{KeySpelling, key_spelling};
use vize_shared_lib::{Span, String};

use super::entity::decode_html_entities;
pub(super) use super::js_comment::RawJs;
use super::js_comment::line_comment_source_as_block;

#[inline]
fn byte_may_need_js_escaping(b: u8) -> bool {
    b < 0x20 || b == b'"' || b == b'&' || b == b'\\' || b == 0x7F || b == 0xC2
}

fn push_hex4(out: &mut String, value: u32) {
    out.push_str("\\u");
    for shift in [12, 8, 4, 0] {
        // A nibble is always a hex digit.
        if let Some(digit) = char::from_digit((value >> shift) & 0xF, 16) {
            out.push(digit);
        }
    }
}

/// Same rule as `vize_atelier_core::codegen::helpers::is_valid_js_identifier`.
pub(super) fn is_valid_js_identifier(s: &str) -> bool {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' || c == '$' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$')
}

pub(super) fn js_expr_source<'a>(js: &JsExpr<'a>) -> RawJs<'a> {
    line_comment_source_as_block(js.source, js.span.start)
        .unwrap_or_else(|| RawJs::Borrowed(js.source))
}

pub(super) fn push_js_expr<L: DomLinks>(cx: &mut super::EmitCx<'_, L>, js: &JsExpr<'_>) {
    let source = js_expr_source(js);
    cx.push_expr(source.as_str(), js.span);
}

pub(super) fn expr_source<'a>(expr: &ExprRef<'a>, allow_identifier: bool) -> Option<RawJs<'a>> {
    match expr {
        ExprRef::Js(js) => Some(js_expr_source(js)),
        ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::MultiStatement => {
            line_comment_source_as_block(opaque.source, opaque.span.start)
        }
        ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::DirectiveClause => {
            Some(RawJs::Borrowed(opaque.source))
        }
        _ => parse_rejected_raw_js(expr, allow_identifier),
    }
}

pub(super) fn parse_rejected_raw_js<'a>(
    expr: &ExprRef<'a>,
    allow_identifier: bool,
) -> Option<RawJs<'a>> {
    let opaque = parse_rejected_opaque(expr)?;
    if allow_identifier && is_valid_js_identifier(opaque.source) {
        return Some(RawJs::Borrowed(opaque.source));
    }
    if trailing_block_comment_value_is_js(opaque.source, opaque.span) {
        return Some(RawJs::Borrowed(opaque.source));
    }
    line_comment_source_as_block(opaque.source, opaque.span.start)
}

pub(super) fn parse_rejected_original_raw_js<'a>(
    expr: &ExprRef<'a>,
    allow_identifier: bool,
) -> Option<&'a str> {
    let opaque = parse_rejected_opaque(expr)?;
    if allow_identifier && is_valid_js_identifier(opaque.source) {
        return Some(opaque.source);
    }
    if trailing_block_comment_value_is_js(opaque.source, opaque.span)
        || line_comment_source_as_block(opaque.source, opaque.span.start).is_some()
    {
        return Some(opaque.source);
    }
    None
}

fn parse_rejected_opaque<'a>(expr: &ExprRef<'a>) -> Option<&'a OpaqueExpr<'a>> {
    let ExprRef::Opaque(opaque) = expr else {
        return None;
    };
    (opaque.reason == OpaqueReason::ParseRejected).then_some(opaque)
}

/// Whether an L2 parse rejection is nevertheless an emitter-supported raw
/// JavaScript spelling (for example a reserved dynamic key or an expression
/// ending in a line comment).
#[doc(hidden)]
pub fn parse_rejected_expression_is_raw_js(expr: &ExprRef<'_>, allow_identifier: bool) -> bool {
    parse_rejected_opaque(expr).is_some_and(|opaque| opaque.source.trim().is_empty())
        || parse_rejected_original_raw_js(expr, allow_identifier).is_some()
}

fn trailing_block_comment_value_is_js(source: &str, span: Span) -> bool {
    strip_trailing_block_comments(source)
        .map(|stripped| super::js_comment::source_is_js(stripped, span.start))
        .unwrap_or(false)
}

fn strip_trailing_block_comments(mut source: &str) -> Option<&str> {
    let original = source;
    loop {
        source = source.trim_end();
        if let Some(end) = source.strip_suffix("*/")
            && let Some((before, _)) = end.rsplit_once("/*")
        {
            source = before;
            continue;
        }
        break;
    }
    let stripped = source.trim_end();
    (stripped.len() < original.len() && !stripped.trim().is_empty()).then_some(stripped)
}

/// Escape `s` for a JavaScript double-quoted string literal, matching
/// `vize_atelier_core::codegen::helpers::escape_js_string`.
pub(super) fn escape_js_string(s: &str) -> String {
    if !s.bytes().any(byte_may_need_js_escaping) {
        return String::from(s);
    }
    escape_decoded_js_string(&decode_html_entities(s))
}

/// Escape final text without interpreting any remaining entity-like spelling.
pub(super) fn escape_decoded_js_string(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '\\' => result.push_str("\\\\"),
            '"' => result.push_str("\\\""),
            '\n' => result.push_str("\\n"),
            '\r' => result.push_str("\\r"),
            '\t' => result.push_str("\\t"),
            '\x08' => result.push_str("\\b"),
            '\x0C' => result.push_str("\\f"),
            c if c.is_control() => push_hex4(&mut result, c as u32),
            c => result.push(c),
        }
    }
    result
}

pub(super) fn push_ident_key<L: DomLinks>(cx: &mut super::EmitCx<'_, L>, name: &str) {
    match key_spelling(name) {
        KeySpelling::Bare => cx.buf.push(name),
        KeySpelling::Quoted => {
            cx.buf.push("\"");
            cx.buf.push(name);
            cx.buf.push("\"");
        }
        KeySpelling::Escaped => cx.push_escaped_quoted_name(name),
    }
}

/// Authored names written between quotes. A name is final text, so a name
/// with a backslash is spelled through the string-literal writer; every other
/// name is copied as it is.
impl<L: DomLinks> super::EmitCx<'_, L> {
    /// Push a dynamic prop name as a double-quoted JavaScript string literal.
    /// The name was already written as a key; see `escape_names`.
    #[inline(always)]
    pub(super) fn push_quoted_name(&mut self, name: &str) {
        if self.escape_names {
            self.push_checked_quoted_name_cold(name);
        } else {
            self.buf.push("\"");
            self.buf.push(name);
            self.buf.push("\"");
        }
    }

    /// Push a name that no key wrote before (a modifier, a directive
    /// argument) as a double-quoted JavaScript string literal.
    #[inline(always)]
    pub(super) fn push_checked_quoted_name(&mut self, name: &str) {
        if vize_shared_lib::general::quoted_name::name_needs_escape(name) {
            self.push_escaped_quoted_name(name);
        } else {
            self.buf.push("\"");
            self.buf.push(name);
            self.buf.push("\"");
        }
    }

    #[cold]
    #[inline(never)]
    fn push_checked_quoted_name_cold(&mut self, name: &str) {
        self.push_checked_quoted_name(name);
    }

    #[cold]
    #[inline(never)]
    fn push_escaped_quoted_name(&mut self, name: &str) {
        self.escape_names = true;
        let contents = vize_shared_lib::general::quoted_name::escaped_name_contents(name);
        self.buf.push("\"");
        self.buf.push(contents.as_str());
        self.buf.push("\"");
    }
}

#[cfg(test)]
mod tests {
    use vize_ir_l2::expr::{ExprRef, JsExpr, OpaqueExpr, OpaqueReason};
    use vize_shared_lib::Span;

    use super::{js_expr_source, parse_rejected_expression_is_raw_js, parse_rejected_raw_js};

    fn rejected<'a>(allocator: &'a vize_shared_lib::Allocator, source: &'a str) -> ExprRef<'a> {
        ExprRef::Opaque(allocator.alloc(OpaqueExpr {
            reason: OpaqueReason::ParseRejected,
            source,
            span: Span::new(0, source.len() as u32),
        }))
    }

    #[test]
    fn rewrites_parsed_js_line_comments() {
        let allocator = vize_shared_lib::Allocator::new();
        let source = "{ value, // note\nnext }";
        let js = JsExpr::parse_in(&allocator, source, Span::new(0, source.len() as u32))
            .expect("object expression with a line comment parses");

        assert_eq!(js_expr_source(js).as_str(), "{ value, /*  note */\nnext }");
    }

    #[test]
    fn rewrites_line_comments_only_when_rewritten_source_is_js() {
        let allocator = vize_shared_lib::Allocator::new();
        let raw = parse_rejected_raw_js(&rejected(&allocator, "ok // comment"), false)
            .expect("line comment can be rewritten");
        assert_eq!(raw.as_str(), "ok /*  comment */");
        assert!(parse_rejected_raw_js(&rejected(&allocator, "ok. // comment"), false).is_none());
    }

    #[test]
    fn classifies_supported_raw_rejections_without_admitting_invalid_syntax() {
        let allocator = vize_shared_lib::Allocator::new();
        for source in [
            "state.ok\n// note\n",
            "state.ok // note\n",
            "state.ok\n// */ + missingName() /*\n",
            "state.雪 / 2 // note\n",
            "state.obj.return / 2 // note\n",
        ] {
            assert_eq!(
                parse_rejected_expression_is_raw_js(&rejected(&allocator, source), false),
                true,
                "{source:?}"
            );
        }
        assert_eq!(
            parse_rejected_expression_is_raw_js(&rejected(&allocator, "class"), true),
            true
        );
        assert_eq!(
            parse_rejected_expression_is_raw_js(&rejected(&allocator, "  \n"), false),
            true
        );
        for source in ["count as", "const x = 1", "x +"] {
            assert_eq!(
                parse_rejected_expression_is_raw_js(&rejected(&allocator, source), false),
                false,
                "{source:?}"
            );
        }
    }
}
