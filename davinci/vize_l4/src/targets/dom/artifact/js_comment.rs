//! Safe raw-JS comment spelling for expression emit boundaries.

use vize_l0::expression_guard::scan::{
    keyword_allows_regex_after, skip_identifier, skip_line_comment, skip_number, skip_quoted,
    skip_regex,
};
use vize_l0::{Allocator, Span, String};
use vize_l2::expr::JsExpr;

#[derive(Clone)]
pub(super) enum RawJs<'a> {
    Borrowed(&'a str),
    Owned(String),
    TrailingLineComment(String),
}

impl RawJs<'_> {
    pub(super) fn as_str(&self) -> &str {
        match self {
            Self::Borrowed(source) => source,
            Self::Owned(source) | Self::TrailingLineComment(source) => source.as_str(),
        }
    }

    pub(super) const fn ends_in_line_comment(&self) -> bool {
        matches!(self, Self::TrailingLineComment(_))
    }
}

pub(super) fn line_comment_source_as_block<'a>(
    source: &'a str,
    span_start: u32,
) -> Option<RawJs<'a>> {
    if !has_line_comment_marker(source) {
        return None;
    }
    let (converted, ends_in_line_comment) = rewrite_line_comments(source);
    if converted == source || !source_is_js(converted.as_str(), span_start) {
        return None;
    }
    Some(if ends_in_line_comment {
        RawJs::TrailingLineComment(converted)
    } else {
        RawJs::Owned(converted)
    })
}

// Short fragments already take the scalar path in the standard substring
// search (fewer than 16 lanes plus the second-byte offset). Spell the known
// pair here so an outlined generic Pattern search cannot turn each candidate
// into a dynamic-length memcmp. Larger sources keep the standard SIMD search.
#[inline]
fn has_line_comment_marker(source: &str) -> bool {
    if source.len() <= 16 {
        source
            .as_bytes()
            .windows(2)
            .any(|pair| matches!(pair, [b'/', b'/']))
    } else {
        source.contains("//")
    }
}

pub(super) fn source_is_js(source: &str, span_start: u32) -> bool {
    let allocator = Allocator::new();
    JsExpr::parse_in(
        &allocator,
        source,
        Span::new(span_start, span_start + source.len() as u32),
    )
    .is_ok()
}

pub(super) fn convert_line_comments_to_block(content: &str) -> String {
    rewrite_line_comments(content).0
}

fn rewrite_line_comments(content: &str) -> (String, bool) {
    let bytes = content.as_bytes();
    // Every scan stops on an ASCII delimiter or at the end, so these
    // ranges are whole chars of `content`.
    let text = |start: usize, end: usize| content.get(start..end).unwrap_or_default();
    let mut result = String::with_capacity(content.len());
    let mut can_start_regex = true;
    let mut ends_in_line_comment = false;
    let mut i = 0;
    while let Some(&byte) = bytes.get(i) {
        match byte {
            b'\'' | b'"' | b'`' => {
                let end = skip_quoted(bytes, i + 1, byte).min(bytes.len());
                result.push_str(text(i, end));
                i = end;
                can_start_regex = false;
            }
            b'/' if bytes.get(i + 1) == Some(&b'/') => {
                let start = i + 2;
                let end = skip_line_comment(bytes, start);
                result.push_str("/* ");
                result.push_str(text(start, end).trim_end().replace("*/", "* /").as_str());
                result.push_str(" */");
                ends_in_line_comment = end == bytes.len();
                i = end;
            }
            b'/' if bytes.get(i + 1) == Some(&b'*') => {
                let end = bytes
                    .get(i + 2..)
                    .and_then(|rest| rest.windows(2).position(|pair| pair == b"*/"))
                    .map_or(bytes.len(), |at| i + 2 + at + 2);
                result.push_str(text(i, end));
                i = end;
            }
            b'/' if can_start_regex => {
                if let Some(end) = skip_regex(bytes, i + 1) {
                    result.push_str(text(i, end));
                    i = end;
                    can_start_regex = false;
                } else {
                    result.push('/');
                    i += 1;
                }
            }
            b'a'..=b'z' | b'A'..=b'Z' | b'_' | b'$' => {
                let end = skip_identifier(bytes, i + 1);
                result.push_str(text(i, end));
                let follows_member_access = content
                    .get(..i)
                    .is_some_and(|before| before.trim_end().ends_with('.'));
                can_start_regex = !follows_member_access
                    && keyword_allows_regex_after(bytes.get(i..end).unwrap_or_default());
                i = end;
            }
            b'0'..=b'9' => {
                let end = skip_number(bytes, i + 1);
                result.push_str(text(i, end));
                i = end;
                can_start_regex = false;
            }
            b')' | b']' | b'}' => {
                result.push(char::from(byte));
                i += 1;
                can_start_regex = false;
            }
            b'+' | b'-' if bytes.get(i + 1) == Some(&byte) => {
                result.push_str(text(i, i + 2));
                i += 2;
                can_start_regex = false;
            }
            _ => {
                let ch = content
                    .get(i..)
                    .and_then(|rest| rest.chars().next())
                    .unwrap_or('\u{FFFD}');
                result.push(ch);
                i += ch.len_utf8();
                if !ch.is_whitespace() {
                    // JavaScript operators and delimiters are ASCII. A
                    // non-ASCII token here can only continue an identifier
                    // (or be rejected when the rewritten source is parsed),
                    // so a following slash is division rather than a regex.
                    can_start_regex = ch.is_ascii();
                }
            }
        }
    }
    (result, ends_in_line_comment)
}

#[cfg(test)]
mod tests {
    use super::{
        convert_line_comments_to_block, has_line_comment_marker, line_comment_source_as_block,
    };

    #[test]
    fn preserves_regex_strings_and_blocks_while_rewriting_line_comments() {
        assert_eq!(
            convert_line_comments_to_block("url.replace(/https?:\\/\\/[^/]+\\//, '//')"),
            "url.replace(/https?:\\/\\/[^/]+\\//, '//')"
        );
        assert_eq!(
            convert_line_comments_to_block("x /* // */ + y // */"),
            "x /* // */ + y /*  * / */"
        );
    }

    #[test]
    fn recognizes_division_after_unicode_and_keyword_members() {
        for source in ["state.雪 / 2 // note\n", "state.obj.return / 2 // note\n"] {
            assert!(
                line_comment_source_as_block(source, 0).is_some(),
                "{source:?}"
            );
        }
    }

    #[test]
    fn marker_query_matches_exact_cases_across_scalar_and_simd_boundaries() {
        for length in 0..=64 {
            let plain = "a".repeat(length);
            assert!(!has_line_comment_marker(&plain), "{plain:?}");
            for at in 0..=length {
                let (before, after) = plain.split_at(at);
                for (marker, expected) in [
                    ("/", false),
                    ("//", true),
                    ("///", true),
                    ("/x/", false),
                    ("雪/😀/", false),
                ] {
                    let source = vize_l0::cstr!("{before}{marker}{after}");
                    assert_eq!(has_line_comment_marker(&source), expected, "{source:?}");
                }
            }
        }
        for (repeated, repeated_has_marker) in [
            ("x", false),
            ("雪😀café", false),
            ("a/", false),
            // The trailing and leading slashes meet at each repeat boundary.
            ("/雪/😀/", true),
        ] {
            let plain = repeated.repeat(8192);
            for (marker, expected) in [("", repeated_has_marker), ("//", true)] {
                for source in [
                    vize_l0::cstr!("{marker}{plain}"),
                    vize_l0::cstr!("{plain}{marker}"),
                ] {
                    assert_eq!(has_line_comment_marker(&source), expected, "{source:?}");
                }
            }
        }
    }
}
