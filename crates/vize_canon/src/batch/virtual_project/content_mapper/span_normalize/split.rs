//! Split a broad verbatim mapping around accepted authored ranges. Every edge
//! is a boundary, so a piece is valid when no earlier interval crosses its
//! start and no interval starting there crosses its end. A sorted sweep avoids
//! comparing every piece against every accepted range in a giant script line.

use std::ops::Range;

use super::{ContentMapperSpanKind, SpanCandidate};

pub(super) fn split_original_overlaps(
    candidate: SpanCandidate,
    overlaps: &mut [Range<usize>],
) -> Vec<SpanCandidate> {
    if overlaps.is_empty() || overlaps.iter().all(|span| *span == candidate.original) {
        return vec![candidate];
    }
    if candidate.kind != ContentMapperSpanKind::Verbatim {
        return Vec::new();
    }

    let mut boundaries = Vec::with_capacity(2 + overlaps.len() * 2);
    boundaries.extend([candidate.original.start, candidate.original.end]);
    for span in overlaps.iter() {
        boundaries.push(span.start.max(candidate.original.start));
        boundaries.push(span.end.min(candidate.original.end));
    }
    boundaries.sort_unstable();
    boundaries.dedup();
    // Reuse the caller's scratch allocation; its next query clears it.
    overlaps.sort_unstable_by_key(|span| span.start);
    let mut remaining = overlaps.iter().peekable();
    let mut furthest_end = 0;
    let pieces = boundaries.windows(2).filter_map(move |window| {
        let &[start, end] = window else {
            return None;
        };
        while remaining.peek().is_some_and(|span| span.start < start) {
            if let Some(span) = remaining.next() {
                furthest_end = furthest_end.max(span.end);
            }
        }
        let crosses_start = furthest_end > start;
        while remaining.peek().is_some_and(|span| span.start == start) {
            if let Some(span) = remaining.next() {
                furthest_end = furthest_end.max(span.end);
            }
        }
        (!crosses_start && furthest_end <= end).then(|| {
            let original = start..end;
            let offset = start - candidate.original.start;
            SpanCandidate {
                generated: candidate.generated.start + offset
                    ..candidate.generated.start + offset + original.len(),
                original,
                kind: ContentMapperSpanKind::Verbatim,
            }
        })
    });
    // Count before allocating: a giant line otherwise doubles a nearly full
    // result buffer, while crossing intervals may produce few or no pieces.
    // Both passes are linear and only the second materializes the rows.
    let mut output = Vec::with_capacity(pieces.clone().count());
    output.extend(pieces);
    output
}

/// The original all-pairs implementation, independent of the sweep. The
/// normalizer's randomized full-output oracle uses this for both index paths.
#[cfg(test)]
pub(super) fn reference(candidate: SpanCandidate, overlaps: &[Range<usize>]) -> Vec<SpanCandidate> {
    if overlaps.is_empty() || overlaps.iter().all(|span| *span == candidate.original) {
        return vec![candidate];
    }
    if candidate.kind != ContentMapperSpanKind::Verbatim {
        return Vec::new();
    }
    let mut boundaries = vec![candidate.original.start, candidate.original.end];
    for span in overlaps {
        boundaries.push(span.start.max(candidate.original.start));
        boundaries.push(span.end.min(candidate.original.end));
    }
    boundaries.sort_unstable();
    boundaries.dedup();
    boundaries
        .windows(2)
        .filter_map(|window| {
            let &[start, end] = window else {
                return None;
            };
            let original = start..end;
            let valid = overlaps
                .iter()
                .all(|span| !super::ranges_overlap(&original, span) || *span == original);
            valid.then(|| {
                let offset = original.start - candidate.original.start;
                SpanCandidate {
                    generated: candidate.generated.start + offset
                        ..candidate.generated.start + offset + original.len(),
                    original,
                    kind: ContentMapperSpanKind::Verbatim,
                }
            })
        })
        .collect()
}

#[cfg(test)]
mod tests;
