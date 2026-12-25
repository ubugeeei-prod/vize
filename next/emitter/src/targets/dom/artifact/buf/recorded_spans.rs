//! Expression links for a recording emit, found without the alignment table
//! when they can be, and with a cheaper table fill when not.
//!
//! [`expression_links`] decomposes every rewritten expression through
//! [`rewritten_identifier_spans`], which fills a table over the authored and
//! inserted bytes. Most rewritten expressions decompose on the first try:
//! keep each authored byte the emitted text repeats, and insert the first
//! rewrite token that starts where it does not. That walk, when it reaches
//! the end, is the table's own first choice at every step, so the links are
//! the same; when it stalls, the table decides.
//!
//! Every function here is `#[inline]` and only the recording sink calls it,
//! so a render function emitted without a map compiles exactly as before.
//!
//! [`expression_links`]: crate::write::document::expression_links
//! [`rewritten_identifier_spans`]: crate::write::rewrite_spans::rewritten_identifier_spans

use alloc::vec;
use alloc::vec::Vec;

use vize_shared_lib::{Span, String};

use crate::write::SpanLink;
use crate::write::rewrite_spans::{MAX_CELLS, PREFIXES, RewrittenIdentifier, SUFFIXES};

/// [`crate::write::document::expression_links`], through
/// [`recorded_identifier_spans`]: the same links.
#[inline]
pub(super) fn recorded_expression_links(
    code: &str,
    span: Span,
    source_text: &str,
) -> Vec<SpanLink> {
    if span.start >= span.end {
        return Vec::new();
    }
    let authored = source_text.get(span.start as usize..span.end as usize);
    let identifiers = authored
        .and_then(|authored| recorded_identifier_spans(authored, code))
        .unwrap_or_default();
    let covers_start = identifiers
        .first()
        .is_some_and(|identifier| identifier.emitted == 0 && identifier.authored == 0);
    let whole = SpanLink {
        generated: Span::new(0, code.len() as u32),
        authored: span,
        name: None,
        segment: !covers_start,
    };
    let named = identifiers.into_iter().map(|identifier| {
        let start = span.start + identifier.authored as u32;
        let emitted = identifier.emitted as u32;
        let emitted_len = (identifier.prefix_len + identifier.name.len()) as u32;
        SpanLink {
            generated: Span::new(emitted, emitted + emitted_len),
            authored: Span::new(start, start + identifier.name.len() as u32),
            name: Some(String::new(identifier.name)),
            segment: true,
        }
    });
    core::iter::once(whole).chain(named).collect()
}

/// [`crate::write::rewrite_spans::rewritten_identifier_spans`], first trying the decomposition it
/// reconstructs without building its table.
#[inline]
pub(super) fn recorded_identifier_spans<'a>(
    authored: &'a str,
    emitted: &str,
) -> Option<Vec<RewrittenIdentifier<'a>>> {
    let inserted = emitted.len().checked_sub(authored.len())?;
    if (authored.len() + 1).saturating_mul(inserted + 1) > MAX_CELLS {
        return None;
    }
    first_choice_spans(authored, emitted, inserted).or_else(|| table_spans(authored, emitted))
}

/// [`crate::write::rewrite_spans::rewritten_identifier_spans`]'s table, comparing tokens only at bytes
/// that start one.
#[inline]
fn table_spans<'a>(authored: &'a str, emitted: &str) -> Option<Vec<RewrittenIdentifier<'a>>> {
    let (original, output) = (authored.as_bytes(), emitted.as_bytes());
    let inserted = output.len().checked_sub(original.len())?;
    let width = inserted + 1;
    if (original.len() + 1).saturating_mul(width) > MAX_CELLS {
        return None;
    }
    let tokens = || PREFIXES.iter().chain(SUFFIXES.iter()).map(|t| t.as_bytes());
    // feasible[i * width + k]: authored[i..] aligns with emitted[i + k..].
    let mut feasible = vec![false; (original.len() + 1) * width];
    let cell = |feasible: &[bool], index: usize| feasible.get(index).copied().unwrap_or(false);
    let same = |i: usize, k: usize| {
        original
            .get(i)
            .is_some_and(|b| output.get(i + k) == Some(b))
    };
    for i in (0..=original.len()).rev() {
        for k in (0..=inserted).rev() {
            let at = output.get(i + k..).unwrap_or_default();
            let keeps = same(i, k) && cell(&feasible, (i + 1) * width + k);
            let ends = i == original.len() && k == inserted;
            // Only a byte that starts a token can start an insertion.
            let inserts = || {
                at.first().is_some_and(|byte| starts_token(*byte))
                    && tokens().any(|t| {
                        k + t.len() <= inserted
                            && at.starts_with(t)
                            && cell(&feasible, i * width + k + t.len())
                    })
            };
            let value = keeps || ends || inserts();
            if let Some(slot) = feasible.get_mut(i * width + k) {
                *slot = value;
            }
        }
    }
    if !cell(&feasible, 0) {
        return None;
    }

    let mut spans = Vec::new();
    let (mut i, mut k) = (0usize, 0usize);
    while i < original.len() || k < inserted {
        if same(i, k) && cell(&feasible, (i + 1) * width + k) {
            i += 1;
            continue;
        }
        let at = output.get(i + k..).unwrap_or_default();
        // A feasible state always keeps a byte or inserts a token.
        let token = tokens().find(|t| {
            k + t.len() <= inserted && at.starts_with(t) && cell(&feasible, i * width + k + t.len())
        })?;
        let is_prefix = PREFIXES.iter().any(|p| p.as_bytes() == token);
        let name = identifier_at(authored, i);
        if is_prefix && !name.is_empty() {
            spans.push(RewrittenIdentifier {
                emitted: i + k,
                authored: i,
                name,
                prefix_len: token.len(),
            });
        }
        k += token.len();
    }
    Some(spans)
}

/// Whether a rewrite token can start with `byte`: the first byte of every
/// [`PREFIXES`] and [`SUFFIXES`] entry.
#[inline(always)]
fn starts_token(byte: u8) -> bool {
    matches!(byte, b'_' | b'$' | b'(' | b')' | b'.')
}

/// Keep every authored byte the emitted text repeats, and otherwise insert
/// the first rewrite token that starts there; `None` when the walk stalls.
#[inline]
fn first_choice_spans<'a>(
    authored: &'a str,
    emitted: &str,
    inserted: usize,
) -> Option<Vec<RewrittenIdentifier<'a>>> {
    let (original, output) = (authored.as_bytes(), emitted.as_bytes());
    let mut spans = Vec::new();
    let (mut i, mut k) = (0usize, 0usize);
    while i < original.len() || k < inserted {
        if original
            .get(i)
            .is_some_and(|b| output.get(i + k) == Some(b))
        {
            i += 1;
            continue;
        }
        let at = output.get(i + k..).unwrap_or_default();
        let token = PREFIXES
            .iter()
            .chain(SUFFIXES.iter())
            .map(|t| t.as_bytes())
            .find(|t| k + t.len() <= inserted && at.starts_with(t))?;
        let is_prefix = PREFIXES.iter().any(|p| p.as_bytes() == token);
        let name = identifier_at(authored, i);
        if is_prefix && !name.is_empty() {
            spans.push(RewrittenIdentifier {
                emitted: i + k,
                authored: i,
                name,
                prefix_len: token.len(),
            });
        }
        k += token.len();
    }
    Some(spans)
}

/// The identifier starting at `offset` in `text`, or `""`: the rule the
/// table's decomposition names identifiers by.
#[inline]
fn identifier_at(text: &str, offset: usize) -> &str {
    let rest = text.get(offset..).unwrap_or_default();
    let starts = rest
        .chars()
        .next()
        .is_some_and(|ch| ch.is_alphabetic() || ch == '_' || ch == '$');
    if !starts {
        return "";
    }
    let end = rest
        .find(|ch: char| !(ch.is_alphanumeric() || ch == '_' || ch == '$'))
        .unwrap_or(rest.len());
    rest.get(..end).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::recorded_identifier_spans;
    use crate::write::rewrite_spans::rewritten_identifier_spans;

    #[test]
    fn the_first_choice_walk_finds_the_table_decomposition() {
        for (authored, emitted) in [
            ("count + offset", "_ctx.count + _ctx.offset"),
            ("a(b)", "$setup.a(_unref(b))"),
            ("n = n + 1", "n.value = n.value + 1"),
            ("new Vector3(1)", "new (_unref(Vector3))(1)"),
            ("_ctx.a", "_ctx.a"),
            ("_x", "_ctx._x"),
            ("a as B", "_ctx.a"),
            ("foo", "__props.bar"),
            ("ab", "a"),
            ("x._y", "_ctx.x._y"),
        ] {
            assert_eq!(
                recorded_identifier_spans(authored, emitted),
                rewritten_identifier_spans(authored, emitted),
                "{authored} -> {emitted}"
            );
        }
    }
}
