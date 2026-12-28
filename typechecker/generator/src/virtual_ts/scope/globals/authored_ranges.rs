//! Index source spans already emitted as authored expressions. The interval
//! union avoids rescanning every mapping for each unresolved reference.

use crate::virtual_ts::VizeMapping;
use std::ops::Range;
use vize_semantic::{Croquis, TemplateExpressionKind};

pub(super) fn interpolations(summary: &Croquis, offset: u32) -> Vec<Range<usize>> {
    let mut ranges: Vec<_> = summary
        .template_expressions
        .iter()
        .filter(|expression| expression.kind == TemplateExpressionKind::Interpolation)
        .map(|expression| (offset + expression.start) as usize..(offset + expression.end) as usize)
        .collect();
    ranges.sort_unstable_by_key(|range| range.start);
    ranges
}

pub(super) fn collect(mappings: &[VizeMapping]) -> Vec<Range<usize>> {
    let mut spans: Vec<_> = mappings
        .iter()
        .flat_map(|mapping| {
            std::iter::once(mapping.src_range.clone())
                .chain(mapping.sub_spans.iter().map(|span| span.src_range.clone()))
        })
        .filter(|range| !range.is_empty())
        .collect();
    spans.sort_unstable_by_key(|range| (range.start, range.end));
    let mut union: Vec<Range<usize>> = Vec::with_capacity(spans.len());
    for span in spans {
        if let Some(last) = union.last_mut()
            && span.start <= last.end
        {
            last.end = last.end.max(span.end);
        } else {
            union.push(span);
        }
    }
    union
}

pub(super) fn contains(spans: &[Range<usize>], offset: usize) -> bool {
    spans
        .get(spans.partition_point(|span| span.end <= offset))
        .is_some_and(|span| span.contains(&offset))
}

/// Same-name shorthand (`:aria-labelledby`) stores the camelized binding while
/// the authored token is longer. A prefix range overlaps the attribute and is
/// dropped, so the instance read is reported in unmapped virtual code.
pub(super) fn authored_binding_len(template: Option<&str>, offset: u32, name: &str) -> usize {
    let Some(rest) = template.and_then(|source| source.get(offset as usize..)) else {
        return name.len();
    };
    if rest.starts_with(name) {
        return name.len();
    }
    if let Some(width) = escaped_binding_len(rest, name) {
        return width;
    }
    let token_len = rest
        .find(|ch: char| !ch.is_ascii_alphanumeric() && ch != '-' && ch != '_')
        .unwrap_or(rest.len());
    let token = rest.get(..token_len).unwrap_or("");
    if crate::virtual_ts::helpers::to_camel_case(token).as_str() == name {
        token_len
    } else {
        name.len()
    }
}

/// Walk only the identifier already resolved by the expression parser.
fn escaped_binding_len(source: &str, name: &str) -> Option<usize> {
    let mut rest = source;
    for expected in name.chars() {
        if let Some(after) = rest.strip_prefix(expected) {
            rest = after;
            continue;
        }
        let escape = rest.strip_prefix("\\u")?;
        let (digits, after) = if let Some(braced) = escape.strip_prefix('{') {
            braced.split_once('}')?
        } else {
            escape.split_at_checked(4)?
        };
        if u32::from_str_radix(digits, 16).ok()? != u32::from(expected) {
            return None;
        }
        rest = after;
    }
    Some(source.len() - rest.len())
}

#[cfg(test)]
mod escaped_binding_tests {
    #[test]
    fn width_uses_the_full_authored_identifier() {
        for token in [r"miss\u0069ng", r"miss\u{69}ng", r"\u006dissing"] {
            assert_eq!(
                super::authored_binding_len(Some(token), 0, "missing"),
                token.len()
            );
        }
    }
}
