//! Streaming tag observations for the established formatter profile.
//!
//! Formatting has its own source-recovery contract: four whitespace bytes,
//! ASCII component names, and `/` terminating unquoted values. Those rules
//! must not be substituted for compiler or document parsing. The visitor
//! reads one original tag once, allocates nothing, and borrows every name and
//! value. It grants no compiler admission, semantic facts or native credit.

use super::lex::dynamic_argument_boundary;
use crate::markup::{DirectivePrefix, DirectiveSyntax};

/// One original opening tag, after every attribute event has been delivered.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OpeningTag<'a> {
    pub name: &'a str,
    pub self_closing: bool,
    /// First byte after the closing `>`, or the original source end.
    pub end: usize,
}

/// One original closing tag, including the formatter's trailing-byte recovery.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClosingTag<'a> {
    pub name: &'a str,
    pub end: usize,
}

/// An authored attribute. Values remain undecoded, without their quote bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Attribute<'a> {
    pub name: &'a str,
    pub value: Option<&'a str>,
}

/// The formatter's established ASCII tag-name vocabulary.
#[inline(always)]
pub fn is_tag_name_char(byte: u8) -> bool {
    matches!(byte, b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'_' | b':' | b'.')
}

#[inline(always)]
fn is_whitespace(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r')
}

#[inline]
fn byte_at(source: &[u8], index: usize) -> u8 {
    source.get(index).copied().unwrap_or(0)
}

/// Read one tag at its original `<` without constructing a tree or a token
/// buffer. Attribute callbacks run in original source order. EOF and malformed
/// attributes retain the established formatter's recovery and physical end.
#[inline]
pub fn visit_opening_tag<'a>(
    text: &'a str,
    start: usize,
    directives: &impl DirectiveSyntax,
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
        let (attribute, end) = read_attribute(text, pos, directives);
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

/// Read a closing tag directly from the original source. Names are borrowed;
/// recovery through trailing bytes does not format, decode or copy them.
#[inline]
pub fn closing_tag(text: &str, start: usize) -> Option<ClosingTag<'_>> {
    let source = text.as_bytes();
    let mut pos = start.checked_add(2)?;
    if source.get(start..pos) != Some(b"</".as_slice()) {
        return None;
    }
    let tag_start = pos;
    while pos < source.len() && source.get(pos).copied().is_some_and(is_tag_name_char) {
        pos += 1;
    }
    if pos == tag_start {
        return None;
    }
    let name = text.get(tag_start..pos).unwrap_or_default();
    while source.get(pos).is_some_and(|&byte| byte != b'>') {
        pos += 1;
    }
    if source.get(pos) == Some(&b'>') {
        pos += 1;
    }
    Some(ClosingTag { name, end: pos })
}

#[inline]
fn read_attribute<'a>(
    text: &'a str,
    start: usize,
    directives: &impl DirectiveSyntax,
) -> (Option<Attribute<'a>>, usize) {
    let source = text.as_bytes();
    let mut pos = start;
    while pos < source.len() {
        let byte = byte_at(source, pos);
        if byte == b'['
            && let Some(prefix) = text.get(start..pos)
            && let Ok(Some(head)) = directives.decompose(prefix, 0)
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
            let value_start = value_pos;
            while value_pos < source.len()
                && !is_whitespace(byte_at(source, value_pos))
                && !matches!(byte_at(source, value_pos), b'>' | b'/')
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
