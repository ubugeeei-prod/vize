use super::*;
use alloc::vec;
use vize_l0::{SourceRoot, String};

fn snapshot(text: &str) -> VersionedSource<'_, (&str, u64)> {
    VersionedSource::new(("doc", 4), 3, SourceRoot::new(text).unwrap())
}

fn apply_records<K: Copy + Eq>(
    source: VersionedSource<'_, K>,
    current: VersionedSource<'_, K>,
    candidates: &[(Span, &str)],
) -> Result<Option<String>, EditError> {
    let records: alloc::vec::Vec<_> = candidates
        .iter()
        .map(|(span, replacement)| TextEdit::new(span.start, span.end, *replacement))
        .collect();
    source.apply_selected_text_edits(current, &records)
}

#[test]
fn same_offset_insertions_preserve_diagnostic_order_and_replacement_boundaries() {
    let source = snapshot("ab");
    let candidates = [
        (Span::new(0, 2), "long"),
        (Span::new(0, 0), "1"),
        (Span::new(0, 1), "X"),
        (Span::new(0, 1), "loses tie"),
        (Span::new(1, 1), "3"),
        (Span::new(0, 0), "2"),
        (Span::new(2, 2), "!"),
    ];
    let selected = source.select_edits(candidates).unwrap().unwrap();
    let set = selected.as_edit_set();
    assert!(
        set.edits()
            .iter()
            .map(|edit| edit.replacement())
            .eq(["1", "2", "X", "3", "!"])
    );
    assert_eq!(set.apply(source).unwrap(), "12X3b!");
    assert_eq!(
        apply_records(source, source, &candidates)
            .unwrap()
            .as_deref(),
        Some("12X3b!")
    );
    assert_eq!(
        source
            .apply_selected_edits(source, candidates)
            .unwrap()
            .as_deref(),
        Some("12X3b!")
    );
    let strict = [
        source.edit(Span::new(0, 0), "1").unwrap(),
        source.edit(Span::new(0, 0), "2").unwrap(),
    ];
    assert_eq!(
        EditSet::new(source, &strict).unwrap_err(),
        EditError::Overlap
    );
}

#[test]
fn invalid_utf8_reversed_and_out_of_range_edits_never_displace_a_valid_edit() {
    let source = snapshot("α🙂z");
    let candidates = [
        (Span::new(1, 2), "a"),
        (Span::new(6, 2), "b"),
        (Span::new(3, 3), "c"),
        (Span::new(0, u32::MAX), "d"),
        (Span::new(2, 6), "🌱"),
    ];
    let selected = source.select_edits(candidates).unwrap().unwrap();
    let set = selected.as_edit_set();
    assert_eq!(set.edits().len(), 1);
    assert_eq!(set.apply(source).unwrap(), "α🌱z");
    assert_eq!(
        apply_records(source, source, &candidates)
            .unwrap()
            .as_deref(),
        Some("α🌱z")
    );
    assert_eq!(
        apply_records(source, source, &candidates[..4]).unwrap(),
        None
    );
    assert_eq!(apply_records(source, source, &[]).unwrap(), None);
    assert_eq!(
        source
            .apply_selected_edits(source, candidates)
            .unwrap()
            .as_deref(),
        Some("α🌱z")
    );
    assert_eq!(source.apply_selected_edits(source, []).unwrap(), None);
    assert_eq!(
        source
            .apply_selected_edits(source, candidates[..4].iter().copied())
            .unwrap(),
        None
    );
    assert!(source.select_edits([]).unwrap().is_none());
    assert!(
        source
            .select_edits(candidates[..4].iter().copied())
            .unwrap()
            .is_none()
    );
}

#[test]
fn publication_and_application_recheck_version_key_and_buffer() {
    let text = String::from("original source is long enough for distinct physical backed buffers");
    let copy = text.clone();
    let source = snapshot(&text);
    let stale = VersionedSource::new(source.key(), 2, source.root());
    let reopened = VersionedSource::new(("doc", 5), 3, source.root());
    for candidates in [
        vec![(Span::new(0, 0), "!")],
        vec![
            (Span::new(0, 1), "X"),
            (Span::new(1, 2), "Y"),
            (Span::new(2, 3), "Z"),
        ],
    ] {
        let compact_candidates = candidates.clone();
        let selected = source.select_edits(candidates).unwrap().unwrap();
        let set = selected.as_edit_set();
        for (current, error) in [
            (stale, EditError::StaleVersion),
            (reopened, EditError::SnapshotMismatch),
            (snapshot(&copy), EditError::SourceMismatch),
        ] {
            assert_eq!(set.check_current(current), Err(error));
            assert_eq!(set.apply(current), Err(error));
            assert_eq!(
                apply_records(source, current, &compact_candidates),
                Err(error)
            );
            assert_eq!(
                source.apply_selected_edits(current, compact_candidates.iter().copied()),
                Err(error)
            );
        }
    }
}

#[test]
fn byte_patches_dense_long_ranges_unicode_and_empty_inserts_keep_exact_output() {
    for (text, candidates, expected) in [
        (
            "αabc🙂",
            vec![
                (Span::new(4, 5), "Z"),
                (Span::new(2, 3), "X"),
                (Span::new(3, 4), "Y"),
            ],
            "αXYZ🙂",
        ),
        (
            "0123456789abcdef",
            vec![
                (Span::new(0, 4), "ABCD"),
                (Span::new(4, 8), "EFGH"),
                (Span::new(8, 12), "IJKL"),
                (Span::new(12, 16), "MNOP"),
            ],
            "ABCDEFGHIJKLMNOP",
        ),
        (
            "αβγδ",
            vec![
                (Span::new(0, 2), "Ω"),
                (Span::new(2, 4), "Ψ"),
                (Span::new(4, 6), "Σ"),
                (Span::new(6, 8), "Δ"),
            ],
            "ΩΨΣΔ",
        ),
        (
            "abc",
            vec![
                (Span::new(0, 0), ""),
                (Span::new(0, 0), ""),
                (Span::new(3, 3), ""),
            ],
            "abc",
        ),
    ] {
        let source = snapshot(text);
        assert_eq!(
            apply_records(source, source, &candidates)
                .unwrap()
                .as_deref(),
            Some(expected)
        );
        let selected = source
            .select_edits(candidates.iter().copied())
            .unwrap()
            .unwrap();
        assert_eq!(selected.as_edit_set().apply(source).unwrap(), expected);
        assert_eq!(
            source
                .apply_selected_edits(source, candidates.iter().copied())
                .unwrap()
                .as_deref(),
            Some(expected)
        );
        assert_eq!(
            source
                .with_selected_edits(candidates, |set| set.apply(source))
                .unwrap()
                .as_deref(),
            Some(expected)
        );
        assert_eq!(source.root().source(), text);
    }
    let source = snapshot("abcdefghijklmnopqrstuvwxyz012345");
    let candidates: [_; 32] =
        core::array::from_fn(|index| (Span::new(index as u32, index as u32 + 1), "X"));
    assert_eq!(
        apply_records(source, source, &candidates)
            .unwrap()
            .as_deref(),
        Some("XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX")
    );
    assert_eq!(
        source
            .apply_selected_edits(source, candidates)
            .unwrap()
            .as_deref(),
        Some("XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX")
    );
    assert_eq!(
        source
            .with_selected_edits(candidates, |set| set.apply(source))
            .unwrap()
            .as_deref(),
        Some("XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX")
    );
}

#[test]
fn small_batches_keep_stable_order_overlap_and_utf8_policy_in_both_interfaces() {
    let source = snapshot("α🙂z");
    for (candidates, expected) in [
        (vec![(Span::new(2, 6), "A")], "αAz"),
        (vec![(Span::new(6, 7), "Z"), (Span::new(0, 2), "A")], "A🙂Z"),
        (
            vec![(Span::new(2, 2), "1"), (Span::new(2, 2), "2")],
            "α12🙂z",
        ),
        (
            vec![(Span::new(2, 6), "A"), (Span::new(2, 6), "loses tie")],
            "αAz",
        ),
        (vec![(Span::new(2, 6), "A"), (Span::new(2, 2), "!")], "α!Az"),
        (
            vec![(Span::new(0, 6), "A"), (Span::new(2, 7), "loses overlap")],
            "Az",
        ),
        (vec![(Span::new(0, 2), "A"), (Span::new(2, 6), "B")], "ABz"),
        (
            vec![(Span::new(1, 2), "invalid"), (Span::new(2, 6), "A")],
            "αAz",
        ),
    ] {
        assert_eq!(
            apply_records(source, source, &candidates)
                .unwrap()
                .as_deref(),
            Some(expected)
        );
        let selected = source
            .select_edits(candidates.iter().copied())
            .unwrap()
            .unwrap();
        assert_eq!(selected.as_edit_set().apply(source).unwrap(), expected);
        assert_eq!(
            source
                .apply_selected_edits(source, candidates.iter().copied())
                .unwrap()
                .as_deref(),
            Some(expected)
        );
        assert_eq!(
            source
                .with_selected_edits(candidates, |set| set.apply(source))
                .unwrap()
                .as_deref(),
            Some(expected),
        );
    }
}

#[test]
fn nonescaping_batches_keep_host_refusals_and_do_not_consume_empty_selections() {
    let text = String::from("original source is long enough for distinct physical backed buffers");
    let copy = text.clone();
    let source = snapshot(&text);
    for candidates in [vec![], vec![(Span::new(0, u32::MAX), "invalid")]] {
        assert_eq!(apply_records(source, source, &candidates).unwrap(), None);
        assert_eq!(
            source
                .apply_selected_edits(source, candidates.iter().copied())
                .unwrap(),
            None
        );
        assert!(
            source
                .with_selected_edits(candidates, |_| -> Result<(), EditError> {
                    panic!("no checked batch exists")
                })
                .unwrap()
                .is_none()
        );
    }
    for (current, error) in [
        (
            VersionedSource::new(source.key(), 2, source.root()),
            EditError::StaleVersion,
        ),
        (
            VersionedSource::new(("doc", 5), 3, source.root()),
            EditError::SnapshotMismatch,
        ),
        (snapshot(&copy), EditError::SourceMismatch),
    ] {
        assert_eq!(
            source.with_selected_edits([(Span::new(0, 0), "!")], |set| set.apply(current)),
            Err(error),
        );
        assert_eq!(
            source.apply_selected_edits(current, [(Span::new(0, 0), "!")]),
            Err(error)
        );
        assert_eq!(
            apply_records(source, current, &[(Span::new(0, 0), "!")]),
            Err(error)
        );
    }
}

#[test]
fn direct_batches_refuse_before_consuming_and_recheck_before_emission() {
    use core::cell::Cell;
    #[derive(Clone, Copy)]
    struct Epoch<'a>(&'a Cell<u8>);
    impl PartialEq for Epoch<'_> {
        fn eq(&self, other: &Self) -> bool {
            self.0.get() == other.0.get()
        }
    }
    impl Eq for Epoch<'_> {}

    let text = String::from("original source is long enough for distinct physical backed buffers");
    let copy = text.clone();
    let source = snapshot(&text);
    for (current, error) in [
        (
            VersionedSource::new(source.key(), 2, source.root()),
            EditError::StaleVersion,
        ),
        (
            VersionedSource::new(("doc", 5), 3, source.root()),
            EditError::SnapshotMismatch,
        ),
        (snapshot(&copy), EditError::SourceMismatch),
    ] {
        let consumed = Cell::new(0);
        let candidates = core::iter::from_fn(|| {
            consumed.set(consumed.get() + 1);
            None::<(Span, &str)>
        });
        assert_eq!(source.apply_selected_edits(current, candidates), Err(error));
        assert_eq!(consumed.get(), 0);
        assert_eq!(source.root().source(), text.as_str());
    }
    // User-provided iteration can invalidate an identity after admission starts.
    // Rechecking before output still refuses while the original bytes stay held.
    let original_epoch = Cell::new(1);
    let current_epoch = Cell::new(1);
    let root = SourceRoot::new("abc").unwrap();
    let source = VersionedSource::new(Epoch(&original_epoch), 3, root);
    let current = VersionedSource::new(Epoch(&current_epoch), 3, root);
    let candidates = core::iter::once((Span::new(0, 1), "X")).inspect(|_| current_epoch.set(2));
    assert_eq!(
        source.apply_selected_edits(current, candidates),
        Err(EditError::SnapshotMismatch)
    );
    assert_eq!(root.source(), "abc");
}

#[test]
fn borrowed_records_refuse_before_into_iter_and_recheck_every_batch_shape() {
    use core::cell::Cell;

    struct RefuseIteration<'edit>(&'edit TextEdit);
    impl<'edit> IntoIterator for RefuseIteration<'edit> {
        type Item = &'edit TextEdit;
        type IntoIter = core::iter::Once<&'edit TextEdit>;
        fn into_iter(self) -> Self::IntoIter {
            let _ = self.0;
            panic!("currentness must be checked before IntoIterator::into_iter")
        }
    }

    let text = String::from("original source is long enough for distinct physical backed buffers");
    let copy = text.clone();
    let source = snapshot(&text);
    let record = TextEdit::replace(0, 1, "X");
    for (current, error) in [
        (
            VersionedSource::new(source.key(), 2, source.root()),
            EditError::StaleVersion,
        ),
        (
            VersionedSource::new(("doc", 5), 3, source.root()),
            EditError::SnapshotMismatch,
        ),
        (snapshot(&copy), EditError::SourceMismatch),
    ] {
        assert_eq!(
            source.apply_selected_text_edits(current, RefuseIteration(&record)),
            Err(error)
        );
        assert_eq!(source.root().source(), text.as_str());
    }

    #[derive(Clone, Copy)]
    struct Epoch<'a>(&'a Cell<u8>);
    impl PartialEq for Epoch<'_> {
        fn eq(&self, other: &Self) -> bool {
            self.0.get() == other.0.get()
        }
    }
    impl Eq for Epoch<'_> {}
    for count in [1, 2, 5] {
        let original_epoch = Cell::new(1);
        let current_epoch = Cell::new(1);
        let root = SourceRoot::new("abcdef").unwrap();
        let source = VersionedSource::new(Epoch(&original_epoch), 3, root);
        let current = VersionedSource::new(Epoch(&current_epoch), 3, root);
        let records: alloc::vec::Vec<_> = (0..count)
            .map(|i| TextEdit::replace(i, i + 1, "X"))
            .collect();
        let candidates = records.iter().inspect(|_| current_epoch.set(2));
        assert_eq!(
            source.apply_selected_text_edits(current, candidates),
            Err(EditError::SnapshotMismatch)
        );
        assert_eq!(root.source(), "abcdef");
        assert!(
            records
                .iter()
                .enumerate()
                .all(|(i, edit)| edit.start == i as u32
                    && edit.end == i as u32 + 1
                    && edit.new_text == "X")
        );
    }
    assert_eq!(
        core::mem::size_of::<CheckedTextEdit<'_>>(),
        core::mem::size_of::<&TextEdit>()
    );
}

#[test]
fn inline_source_construction_keeps_the_exact_bytes_and_inline_representation() {
    let full_inline = "x".repeat(String::default().capacity());
    for text in ["", "α🙂", full_inline.as_str()] {
        let source = snapshot(text);
        let candidates = [(Span::new(0, 0), "")];
        let direct = source
            .apply_selected_edits(source, candidates)
            .unwrap()
            .unwrap();
        let records = apply_records(source, source, &candidates).unwrap().unwrap();
        let selected = source.select_edits(candidates).unwrap().unwrap();
        let owned = selected.as_edit_set().apply(source).unwrap();
        for output in [direct, records, owned] {
            assert_eq!(output.as_str(), text);
            assert!(!output.is_heap_allocated());
        }
        assert_eq!(source.root().source(), text);
    }
}
