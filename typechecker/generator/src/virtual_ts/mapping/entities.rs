//! Project decoded attribute fragments onto authored template bytes.

use super::{VizeMapping, VizeSubSpan};

/// Split unchanged runs around entities. Rewritten bindings already have
/// their own generated ranges and need only their authored endpoints rebased.
pub(crate) fn rebase_entities(
    mapping: &mut VizeMapping,
    decoded: &str,
    template: &str,
    offset: usize,
) {
    let base = mapping.src_range.start;
    let Some(raw) = template.get(base - offset..mapping.src_range.end - offset) else {
        return;
    };
    if raw == decoded {
        return;
    }
    let offsets = vize_semantic::drawer::AuthoredSourceOffsets::attribute(raw);
    let authored = |at: usize| base + offsets.offset(at as u32) as usize;
    let mut spans = Vec::new();
    for span in &mapping.sub_spans {
        let start = span.src_range.start - base;
        let end = if span.src_range == mapping.src_range {
            decoded.len()
        } else {
            span.src_range.end - base
        };
        let Some(text) = decoded.get(start..end) else {
            continue;
        };
        let mut run = start;
        if span.gen_range.len() == text.len() {
            for (index, ch) in text.char_indices() {
                let at = start + index;
                let after = at + ch.len_utf8();
                if authored(after) - authored(at) == ch.len_utf8() {
                    continue;
                }
                for part in [run..at, at..after] {
                    if !part.is_empty() {
                        let generated = span.gen_range.start + (part.start - start);
                        spans.push(VizeSubSpan {
                            gen_range: generated..generated + part.len(),
                            src_range: authored(part.start)..authored(part.end),
                        });
                    }
                }
                run = after;
            }
        }
        if run < end {
            spans.push(VizeSubSpan {
                gen_range: span.gen_range.start + (run - start)..span.gen_range.end,
                src_range: authored(run)..authored(end),
            });
        }
    }
    mapping.sub_spans = spans;
}
