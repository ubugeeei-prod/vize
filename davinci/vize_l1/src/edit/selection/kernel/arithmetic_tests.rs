#[cfg(test)]
mod laws {
    use super::super::*;
    use alloc::{string::String as OwnedString, vec::Vec};
    use core::cell::RefCell;
    use vize_l0::SourceRoot;

    // Test-only original general algorithms, copied from authored b4 kernel blob
    // e4003b4757f61464b04138af38db29dbaac53838. No timed harness or existing oracle is changed.
    fn old_compact<E: Entry>(
        edits: &mut [E],
        classify_single_byte: bool,
    ) -> Result<Compacted, EditError> {
        let mut kept = 0;
        let mut last_end = 0;
        let mut removed = 0usize;
        let mut added = Some(0usize);
        let mut single_byte = true;
        for read in 0..edits.len() {
            let edit = edits.get(read).ok_or(EditError::InvalidRange)?;
            let span = edit.span();
            if span.start < last_end {
                continue;
            }
            last_end = span.end;
            let removed_bytes = (span.end - span.start) as usize;
            // Accepted spans are disjoint, so removed bytes cannot exceed the source.
            removed += removed_bytes;
            added = added.and_then(|len| {
                let replacement_len = edit.replacement().len();
                if classify_single_byte && single_byte {
                    single_byte = removed_bytes == 1 && replacement_len == 1;
                }
                len.checked_add(replacement_len)
            });
            if kept != read {
                let edit = *edit;
                *edits.get_mut(kept).ok_or(EditError::InvalidRange)? = edit;
            }
            kept += 1;
        }
        Ok(Compacted {
            kept,
            removed,
            added,
            single_byte,
        })
    }

    fn old_small_length<E: Entry>(source_len: usize, edits: &[E]) -> Result<usize, EditError> {
        let removed = edits
            .iter()
            .map(|edit| {
                let span = edit.span();
                (span.end - span.start) as usize
            })
            .sum();
        let added = edits.iter().try_fold(0usize, |len, edit| {
            len.checked_add(edit.replacement().len())
        });
        finish_length(source_len, removed, added)
    }

    #[derive(Clone, Copy)]
    struct Observed<'a> {
        id: usize,
        span: Span,
        replacement: &'a str,
        visits: &'a RefCell<Vec<(usize, bool)>>,
    }
    impl Entry for Observed<'_> {
        fn span(&self) -> Span {
            self.visits.borrow_mut().push((self.id, false));
            self.span
        }
        fn replacement(&self) -> &str {
            self.visits.borrow_mut().push((self.id, true));
            self.replacement
        }
    }

    #[test]
    fn bounded_small_shapes_preserve_original_length_results_and_exact_getter_order() {
        let visits = RefCell::new(Vec::new());
        for records in [
            &[][..],
            &[(0, 0, "")][..],
            &[(0, 2, "Ω")][..],
            &[(0, 0, "!"), (0, 0, "?")][..],
            &[(0, 1, ""), (1, 3, "longer")][..],
            &[(0, 1, "A"), (1, 2, "B"), (2, 3, "C")][..],
        ] {
            let edits: Vec<_> = records
                .iter()
                .enumerate()
                .map(|(id, &(start, end, replacement))| Observed {
                    id,
                    span: Span::new(start, end),
                    replacement,
                    visits: &visits,
                })
                .collect();
            let removed: usize = records.iter().map(|&(a, b, _)| (b - a) as usize).sum();
            for source_len in [removed, removed + 8, u32::MAX as usize, usize::MAX] {
                visits.borrow_mut().clear();
                let expected = old_small_length(source_len, &edits);
                let expected_visits = visits.borrow().clone();
                visits.borrow_mut().clear();
                assert_eq!(small_length(source_len, &edits), expected);
                assert_eq!(*visits.borrow(), expected_visits);
            }
        }
        let limit = u32::MAX as usize;
        for (source, removed, added, expected) in [
            (0, 0, Some(0), Ok(0)),
            (limit, 0, Some(0), Ok(limit)),
            (limit, 1, Some(1), Ok(limit)),
            (limit, 0, Some(1), Err(EditError::OutputTooLarge)),
            (limit, 1, Some(2), Err(EditError::OutputTooLarge)),
            (0, 0, None, Err(EditError::OutputTooLarge)),
            (1, 0, Some(usize::MAX), Err(EditError::OutputTooLarge)),
        ] {
            assert_eq!(finish_length(source, removed, added), expected);
        }
    }

    fn packet(text: &str, candidates: &[(Span, &str)]) {
        let root = SourceRoot::new(text).unwrap();
        let source = VersionedSource::new(("doc", 4u8), 3, root);
        let mut original: Vec<_> = candidates
            .iter()
            .copied()
            .filter(|(span, _)| root.contains_span(*span))
            .map(|(span, replacement)| Replacement { span, replacement })
            .collect();
        original.sort_by_key(|edit| (edit.span.start, edit.span.end));
        let mut expected = None;
        if !original.is_empty() {
            let summary = old_compact(&mut original, false).unwrap();
            original.truncate(summary.kept);
            let len = finish_length(text.len(), summary.removed, summary.added).unwrap();
            let mut output = OwnedString::new();
            let mut cursor = 0;
            for edit in &original {
                output.push_str(&text[cursor..edit.span.start as usize]);
                output.push_str(edit.replacement);
                cursor = edit.span.end as usize;
            }
            output.push_str(&text[cursor..]);
            assert_eq!(output.len(), len);
            expected = Some(output);
        }
        let records: Vec<_> = candidates
            .iter()
            .map(|(span, replacement)| TextEdit::new(span.start, span.end, *replacement))
            .collect();
        let direct = source
            .apply_selected_edits(source, candidates.iter().copied())
            .unwrap();
        let borrowed = source.apply_selected_text_edits(source, &records).unwrap();
        let callback = source
            .with_selected_edits(candidates.iter().copied(), |set| set.apply(source))
            .unwrap();
        let owned = source
            .select_edits(candidates.iter().copied())
            .unwrap()
            .map(|selected| selected.as_edit_set().apply(source).unwrap());
        for output in [direct, borrowed, callback, owned] {
            assert_eq!(output.as_deref(), expected.as_deref());
        }
        assert_eq!(source.root().source(), text);
    }

    #[test]
    fn every_accepted_byte_prefix_and_first_other_class_matches_the_old_full_packet() {
        let text = "abcdefghijklmnop";
        for prefix in 0..=12u32 {
            for (width, replacement) in [(0, ""), (0, "!"), (1, ""), (1, "Q"), (1, "QQ"), (2, "Ω")]
            {
                let mut candidates: Vec<_> =
                    (0..prefix).map(|i| (Span::new(i, i + 1), "X")).collect();
                // Every prefix has accepted adjacent bytes, duplicate overlaps,
                // zero-width ties, and a first transition at an independently varied position.
                candidates.push((Span::new(prefix, prefix + width), replacement));
                candidates.push((Span::new(prefix, prefix + width), "discarded overlap"));
                for i in prefix + width..16 {
                    candidates.push((Span::new(i, i + 1), "Y"));
                }
                candidates.push((Span::new(0, 16), "discarded broad overlap"));
                candidates.sort_by_key(|(span, _)| (span.start, span.end));
                for classify in [false, true] {
                    let visits = RefCell::new(Vec::new());
                    let edits: Vec<_> = candidates
                        .iter()
                        .enumerate()
                        .map(|(id, &(span, replacement))| Observed {
                            id,
                            span,
                            replacement,
                            visits: &visits,
                        })
                        .collect();
                    let mut old = edits.clone();
                    let expected = old_compact(&mut old, classify).unwrap();
                    let expected_visits = visits.borrow().clone();
                    visits.borrow_mut().clear();
                    let mut actual = edits;
                    let result = compact(&mut actual, classify).unwrap();
                    assert_eq!(
                        (
                            result.kept,
                            result.removed,
                            result.added,
                            result.single_byte
                        ),
                        (
                            expected.kept,
                            expected.removed,
                            expected.added,
                            expected.single_byte
                        )
                    );
                    assert_eq!(*visits.borrow(), expected_visits);
                    for (a, b) in actual[..result.kept].iter().zip(&old[..expected.kept]) {
                        assert_eq!((a.span, a.replacement), (b.span, b.replacement));
                    }
                }
                packet(text, &candidates);
                candidates.reverse();
                packet(text, &candidates);
            }
        }
        let choices = [
            (Span::new(0, 0), "!"),
            (Span::new(0, 1), "A"),
            (Span::new(1, 3), "Ω"),
            (Span::new(3, 7), "🌱"),
            (Span::new(7, 8), ""),
            (Span::new(8, 8), ""),
            (Span::new(2, 3), "invalid boundary"),
            (Span::new(8, 1), "reversed"),
            (Span::new(0, u32::MAX), "outside"),
        ];
        packet("aα🙂b", &[]);
        for a in choices {
            packet("aα🙂b", &[a]);
            for b in choices {
                packet("aα🙂b", &[a, b]);
                for c in choices {
                    packet("aα🙂b", &[a, b, c]);
                }
            }
        }
    }

    #[test]
    fn spare_push_keeps_historical_capacity_transitions_and_every_entry() {
        macro_rules! same_storage {
            ($capacity:literal, $entries:expr) => {{
                let mut old = SmallVec::<[_; $capacity]>::new();
                let mut actual = SmallVec::<[_; $capacity]>::new();
                assert_eq!(old.capacity(), actual.capacity());
                for edit in $entries {
                    // The original fallible push protocol is the reference.
                    old.try_reserve(1).unwrap();
                    old.push(edit);
                    Storage::try_push(&mut actual, edit).unwrap();
                    assert_eq!(old.len(), actual.len());
                    assert_eq!(old.capacity(), actual.capacity());
                    for (a, b) in old.iter().zip(actual.iter()) {
                        assert_eq!(a.span(), b.span());
                        assert_eq!(a.replacement(), b.replacement());
                    }
                }
            }};
        }
        let text = "x".repeat(257);
        let snapshot = VersionedSource::new(("storage", 1u8), 4, SourceRoot::new(&text).unwrap());
        let records: Vec<_> = (0..257).map(|n| TextEdit::replace(n, n + 1, "z")).collect();
        same_storage!(
            2,
            records.iter().map(|edit| SpanEdit {
                snapshot,
                span: Span::new(edit.start, edit.end),
                replacement: edit.new_text.as_str(),
            })
        );
        same_storage!(
            4,
            records.iter().map(|edit| Replacement {
                span: Span::new(edit.start, edit.end),
                replacement: edit.new_text.as_str(),
            })
        );
        same_storage!(4, records.iter().map(CheckedTextEdit));
    }
}
