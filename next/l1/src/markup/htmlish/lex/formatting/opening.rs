//! Borrowed opening-tag syntax under the existing formatter recovery profile.

use super::{super::dynamic_argument_boundary, is_tag_name_char};
use crate::markup::{DirectivePrefix, DirectiveSyntax, VueDirectives};

/// The original opening name and the tail consumed after its attributes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OpeningTag<'a> {
    pub name: &'a str,
    pub self_closing: bool,
    /// First byte after `>`, or EOF for an unfinished tag.
    pub end: usize,
}

/// One original attribute; values retain entities and omit their quotes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Attribute<'a> {
    pub name: &'a str,
    pub value: Option<&'a str>,
}

/// Observe one original header without allocating a token buffer or parsing
/// the surrounding template again. Attributes arrive in authored order.
///
/// This is the same recovery profile as [`super::closing_tag`], rather than
/// compiler admission. The Vue directive provider owns dynamic-argument syntax;
/// formatting retains its four whitespace bytes and incomplete-header policy.
#[inline]
pub fn visit_opening_tag<'a>(
    text: &'a str,
    start: usize,
    mut visit: impl FnMut(Attribute<'a>),
) -> Option<OpeningTag<'a>> {
    let source = text.as_bytes();
    if source.get(start) != Some(&b'<') {
        return None;
    }
    let mut pos = start.checked_add(1)?;
    let tag_start = pos;
    while pos < source.len() && is_tag_name_char(byte_at(source, pos)) {
        pos += 1;
    }
    if pos == tag_start {
        return None;
    }
    let name = text.get(tag_start..pos).unwrap_or_default();
    let mut self_closing = false;
    while pos < source.len() && byte_at(source, pos) != b'>' {
        while pos < source.len() && is_whitespace(byte_at(source, pos)) {
            pos += 1;
        }
        if pos >= source.len() {
            break;
        }
        if byte_at(source, pos) == b'/' {
            self_closing = true;
            pos += 1;
            continue;
        }
        if byte_at(source, pos) == b'>' {
            break;
        }
        let (attribute, end) = attribute(text, pos);
        if let Some(attribute) = attribute {
            visit(attribute);
        }
        pos = end;
    }
    if pos < source.len() && byte_at(source, pos) == b'>' {
        pos += 1;
    }
    Some(OpeningTag {
        name,
        self_closing,
        end: pos,
    })
}

#[inline]
fn attribute(text: &str, start: usize) -> (Option<Attribute<'_>>, usize) {
    let source = text.as_bytes();
    let mut pos = start;
    while pos < source.len() {
        let byte = byte_at(source, pos);
        if byte == b'['
            && let Some(prefix) = text.get(start..pos)
            && let Ok(Some(head)) = VueDirectives.decompose(prefix, 0)
            && head.arg.is_none()
            && head.modifiers.start == head.modifiers.end
            && (head.prefix != DirectivePrefix::Full
                || head.name.start != head.name.end && prefix.ends_with(':'))
        {
            let (end, closed) = dynamic_argument_boundary(text.get(pos + 1..).unwrap_or_default());
            pos += 1 + end + usize::from(closed);
            if !closed {
                break;
            }
            continue;
        }
        if is_whitespace(byte) || matches!(byte, b'>' | b'/' | b'=') {
            break;
        }
        pos += 1;
    }
    if pos == start {
        return (None, pos + 1);
    }
    let name = text.get(start..pos).unwrap_or_default();
    let mut value_pos = pos;
    while value_pos < source.len() && is_whitespace(byte_at(source, value_pos)) {
        value_pos += 1;
    }
    let value = if value_pos < source.len() && byte_at(source, value_pos) == b'=' {
        value_pos += 1;
        while value_pos < source.len() && is_whitespace(byte_at(source, value_pos)) {
            value_pos += 1;
        }
        if value_pos < source.len() && matches!(byte_at(source, value_pos), b'"' | b'\'') {
            let quote = byte_at(source, value_pos);
            value_pos += 1;
            let value_start = value_pos;
            while value_pos < source.len() && byte_at(source, value_pos) != quote {
                value_pos += 1;
            }
            let value = text.get(value_start..value_pos).unwrap_or_default();
            if value_pos < source.len() {
                value_pos += 1;
            }
            pos = value_pos;
            Some(value)
        } else {
            // A slash inside an unquoted value is data, including before `>`.
            // Only a slash reached outside the value marks a self-closing tag.
            let value_start = value_pos;
            while value_pos < source.len()
                && !is_whitespace(byte_at(source, value_pos))
                && byte_at(source, value_pos) != b'>'
            {
                value_pos += 1;
            }
            let value = text.get(value_start..value_pos).unwrap_or_default();
            pos = value_pos;
            Some(value)
        }
    } else {
        None
    };
    (Some(Attribute { name, value }), pos)
}

#[inline(always)]
fn is_whitespace(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r')
}

#[inline]
fn byte_at(source: &[u8], index: usize) -> u8 {
    source.get(index).copied().unwrap_or(0)
}
