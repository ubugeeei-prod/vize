//! Identifier spans for context-rewritten template expressions (P3-9).
//!
//! Template expressions reach the emitters already rewritten: the transform
//! and the codegen scope pass splice context accessors around identifier
//! references (`msg` → `_ctx.msg`, `$setup.msg`, `_unref(msg)`,
//! `msg.value`) and keep every other byte verbatim. The rewrite edits are
//! pure insertions from a closed alphabet, so the emitted text is the authored
//! text with alphabet tokens inserted.
//!
//! [`rewritten_identifier_spans`] recovers those insertion points *exactly*:
//! it only answers when the emitted text decomposes into the authored bytes in
//! order plus alphabet tokens, and it prefers keeping an authored byte over
//! treating it as an insertion, so a literal `_ctx.` the author wrote is never
//! mistaken for a rewrite. Each returned pair anchors the first byte of a
//! rewritten identifier (its accessor prefix) to the identifier's first
//! authored byte, which is the span shape TS-31 requires to be byte-exact.
//! Anything else — TypeScript stripping, comment rewriting, props-alias
//! renames — makes the decomposition fail and yields no identifier spans; the
//! expression keeps its whole-expression anchor.

/// Accessor prefixes the rewrite inserts before an identifier reference.
const PREFIXES: [&str; 8] = [
    "_ctx.",
    "$setup.",
    "$props.",
    "$data.",
    "$options.",
    "__props.",
    "_unref(",
    "(_unref(",
];

/// Tokens the rewrite inserts after an identifier reference.
const SUFFIXES: [&str; 2] = [")", ".value"];

/// Largest alignment table (authored bytes × inserted bytes) worth building.
/// Beyond it the expression keeps only its whole-expression anchor.
const MAX_CELLS: usize = 1 << 22;

/// One rewritten identifier: its offset in the emitted text, its offset in the
/// authored text, its authored name, and the length of the accessor prefix
/// the rewrite inserted before it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RewrittenIdentifier<'a> {
    pub emitted: usize,
    pub authored: usize,
    pub name: &'a str,
    pub prefix_len: usize,
}

impl RewrittenIdentifier<'_> {
    /// Length of the rewritten reference in the emitted text: the accessor
    /// prefix plus the name.
    pub fn emitted_len(&self) -> usize {
        self.prefix_len + self.name.len()
    }
}

/// Decompose `emitted` into `authored` plus rewrite insertions and return the
/// rewritten identifiers, or `None` when no exact decomposition exists.
pub fn rewritten_identifier_spans<'a>(
    authored: &'a str,
    emitted: &str,
) -> Option<Vec<RewrittenIdentifier<'a>>> {
    rewritten_identifier_spans_with_prefix(authored, emitted, None)
}

/// Recover an expression using the actual collision-safe receiver selected by
/// its emitter, in addition to the ordinary context rewrite alphabet.
pub(super) fn rewritten_identifier_spans_with_prefix<'a>(
    authored: &'a str,
    emitted: &str,
    receiver_prefix: Option<&str>,
) -> Option<Vec<RewrittenIdentifier<'a>>> {
    let (original, output) = (authored.as_bytes(), emitted.as_bytes());
    let inserted = output.len().checked_sub(original.len())?;
    let width = inserted + 1;
    if (original.len() + 1).saturating_mul(width) > MAX_CELLS {
        return None;
    }
    let prefixes = || PREFIXES.iter().copied().chain(receiver_prefix);
    let tokens = || {
        prefixes()
            .chain(SUFFIXES.iter().copied())
            .map(str::as_bytes)
    };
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
            let inserts = || {
                tokens().any(|t| {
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
        let is_prefix = prefixes().any(|p| p.as_bytes() == token);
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

/// The identifier starting at `offset` in `text`, or `""`.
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
    use super::{RewrittenIdentifier, rewritten_identifier_spans};

    fn spans<'a>(authored: &'a str, emitted: &str) -> Option<Vec<(usize, usize, &'a str)>> {
        rewritten_identifier_spans(authored, emitted).map(|spans| {
            spans
                .into_iter()
                .map(
                    |RewrittenIdentifier {
                         emitted,
                         authored,
                         name,
                         ..
                     }| (emitted, authored, name),
                )
                .collect()
        })
    }

    #[test]
    fn every_context_prefix_is_anchored_to_its_identifier() {
        assert_eq!(
            spans("count + offset", "_ctx.count + _ctx.offset"),
            Some(vec![(0, 0, "count"), (13, 8, "offset")])
        );
        assert_eq!(
            spans("a(b)", "$setup.a(_unref(b))"),
            Some(vec![(0, 0, "a"), (9, 2, "b")])
        );
        assert_eq!(spans("n = n + 1", "n.value = n.value + 1"), Some(vec![]));
        assert_eq!(
            rewritten_identifier_spans("new Vector3(1)", "new (_unref(Vector3))(1)"),
            Some(vec![RewrittenIdentifier {
                emitted: 4,
                authored: 4,
                name: "Vector3",
                prefix_len: 8
            }])
        );
    }

    #[test]
    fn authored_bytes_win_over_insertions() {
        // `_ctx` authored verbatim is kept; only the inserted prefix anchors.
        assert_eq!(spans("_ctx.a", "_ctx.a"), Some(vec![]));
        assert_eq!(spans("_x", "_ctx._x"), Some(vec![(0, 0, "_x")]));
        assert_eq!(spans("c", "_ctx.c"), Some(vec![(0, 0, "c")]));
    }

    #[test]
    fn the_selected_receiver_preserves_every_identifier_link() {
        use super::rewritten_identifier_spans_with_prefix;
        for (output, prefix, argument) in [
            ("$setup.probe(_ctx.label)", "$setup.", 13),
            ("$setup_.probe(_ctx.label)", "$setup_.", 14),
            ("$setup__.probe(_ctx.label)", "$setup__.", 15),
        ] {
            assert_eq!(
                rewritten_identifier_spans_with_prefix("probe(label)", output, Some(prefix)),
                Some(vec![
                    RewrittenIdentifier {
                        emitted: 0,
                        authored: 0,
                        name: "probe",
                        prefix_len: prefix.len()
                    },
                    RewrittenIdentifier {
                        emitted: argument,
                        authored: 6,
                        name: "label",
                        prefix_len: 5
                    },
                ])
            );
        }
        assert_eq!(
            rewritten_identifier_spans("probe(label)", "$setup_.probe(_ctx.label)"),
            None
        );
        assert_eq!(
            rewritten_identifier_spans_with_prefix(
                "$setup_.probe",
                "$setup_.probe",
                Some("$setup_.")
            ),
            Some(vec![])
        );
        assert_eq!(
            rewritten_identifier_spans_with_prefix(
                "probe(label)",
                "$other.probe(_ctx.label)",
                Some("$setup_.")
            ),
            None
        );
    }

    #[test]
    fn non_insertion_rewrites_yield_no_spans() {
        assert_eq!(spans("a as B", "_ctx.a"), None);
        assert_eq!(spans("foo", "__props.bar"), None);
        assert_eq!(spans("ab", "a"), None);
    }
}
