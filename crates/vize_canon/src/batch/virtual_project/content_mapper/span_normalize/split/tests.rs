use super::{ContentMapperSpanKind, SpanCandidate, reference, split_original_overlaps};
use std::ops::Range;

fn candidate(original: Range<usize>) -> SpanCandidate {
    SpanCandidate {
        generated: 100_000..100_000 + original.len(),
        original,
        kind: ContentMapperSpanKind::Verbatim,
    }
}

fn rows(spans: Vec<SpanCandidate>) -> Vec<(Range<usize>, Range<usize>, ContentMapperSpanKind)> {
    spans
        .into_iter()
        .map(|span| (span.generated, span.original, span.kind))
        .collect()
}

#[test]
fn crossing_clipped_duplicate_and_empty_ranges_match_the_original() {
    let original = 10..30;
    for mut overlaps in [
        vec![10..20, 10..20, 20..25],
        vec![5..15, 20..35],
        vec![12..25, 15..20, 20..28],
        vec![15..15, 20..20, 25..25],
        vec![10..10, 10..30, 30..30],
        vec![10..20, 15..15, 20..30],
    ] {
        let expected = rows(reference(candidate(original.clone()), &overlaps));
        assert_eq!(
            rows(split_original_overlaps(
                candidate(original.clone()),
                &mut overlaps
            )),
            expected
        );
    }
}

#[test]
fn arbitrary_overlap_sweeps_preserve_every_piece() {
    let mut state = 0xd1b5_4a32_d192_ed03_u64;
    let mut next = |bound: u64| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state % bound) as usize
    };
    for _ in 0..10_000 {
        let start = next(20);
        let original = start..start + 1 + next(100);
        let mut overlaps = (0..next(150))
            .filter_map(|_| {
                let at = next(140);
                let span = at..at + next(60);
                (original.start < span.end && span.start < original.end).then_some(span)
            })
            .collect::<Vec<_>>();
        let expected = rows(reference(candidate(original.clone()), &overlaps));
        assert_eq!(
            rows(split_original_overlaps(candidate(original), &mut overlaps)),
            expected
        );
    }
}

#[test]
fn one_giant_line_preserves_all_32769_exact_pieces() {
    let names = 16_384;
    let mut overlaps = (0..names)
        .rev()
        .map(|index| 4 * index + 1..4 * index + 2)
        .collect::<Vec<_>>();
    let mut expected = Vec::new();
    let mut at = 0;
    for index in 0..names {
        let name = 4 * index + 1..4 * index + 2;
        for original in [at..name.start, name.clone()] {
            expected.push((
                100_000 + original.start..100_000 + original.end,
                original,
                ContentMapperSpanKind::Verbatim,
            ));
        }
        at = name.end;
    }
    let end = names * 4 + 1;
    expected.push((
        100_000 + at..100_000 + end,
        at..end,
        ContentMapperSpanKind::Verbatim,
    ));
    assert_eq!(
        rows(split_original_overlaps(candidate(0..end), &mut overlaps)),
        expected
    );
}
