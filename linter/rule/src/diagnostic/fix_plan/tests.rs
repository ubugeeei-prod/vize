use super::*;
use vize_shared_lib::SourceRoot;

const SOURCE: &str = "前\r\nα=雪;\r\n尾";
const BODY: &str = "α=雪;\r\n";
const BODY_START: usize = 5;

fn snapshot(source: &str) -> VersionedSource<'_, (&str, u64)> {
    VersionedSource::new(("opened document", 17), 7, SourceRoot::new(source).unwrap())
}

#[test]
fn original_body_plan_borrows_replacements_and_applies_once_in_source_order() {
    let fix = Fix::with_edits(
        "Unicode body",
        vec![
            TextEdit::replace(0, 2, "β"),
            TextEdit::replace(3, 6, "🌸"),
            TextEdit::insert(9, "\t"),
        ],
    );
    let frame = snapshot(SOURCE);
    let mut scratch = SmallVec::new();
    let plan = fix
        .checked_plan(frame, BODY, BODY_START, &mut scratch)
        .unwrap();
    assert_eq!(plan.edits().len(), 3);
    assert_eq!(plan.edits()[0].span(), Span::new(5, 7));
    assert_eq!(plan.edits()[1].span(), Span::new(8, 11));
    assert_eq!(plan.edits()[2].span(), Span::new(14, 14));
    for (original, checked) in fix.edits.iter().zip(plan.edits()) {
        assert_eq!(original.new_text.as_ptr(), checked.replacement().as_ptr());
    }
    assert_eq!(plan.apply(frame).unwrap(), "前\r\nβ=🌸;\r\n\t尾");
    assert_eq!(SOURCE, "前\r\nα=雪;\r\n尾");
}

#[test]
fn snapshot_identity_version_and_original_buffer_remain_required() {
    let source = SOURCE.to_string();
    let equal_copy = source.clone();
    let frame = snapshot(&source);
    let fix = Fix::new("replace", TextEdit::replace(0, 2, "β"));
    let mut scratch = SmallVec::new();
    let plan = fix
        .checked_plan(frame, BODY, BODY_START, &mut scratch)
        .unwrap();
    let root = frame.root();
    assert_eq!(
        plan.check_current(VersionedSource::new(("opened document", 18), 7, root)),
        Err(EditError::SnapshotMismatch)
    );
    assert_eq!(
        plan.check_current(VersionedSource::new(frame.key(), 8, root)),
        Err(EditError::StaleVersion)
    );
    assert_eq!(
        plan.check_current(snapshot(&equal_copy)),
        Err(EditError::SourceMismatch)
    );
    assert_eq!(plan.apply(frame).unwrap(), "前\r\nβ=雪;\r\n尾");
}

#[test]
fn invalid_ranges_boundaries_and_conflicts_refuse_the_whole_plan() {
    for (edits, expected) in [
        (vec![TextEdit::replace(2, 1, "x")], EditError::InvalidRange),
        (vec![TextEdit::insert(10, "x")], EditError::InvalidRange),
        (
            vec![TextEdit::insert(u32::MAX, "x")],
            EditError::InvalidRange,
        ),
        (
            vec![TextEdit::replace(1, 2, "x")],
            EditError::NonUtf8Boundary,
        ),
        (
            vec![TextEdit::replace(3, 4, "x")],
            EditError::NonUtf8Boundary,
        ),
        (
            vec![TextEdit::insert(3, "a"), TextEdit::insert(2, "b")],
            EditError::Unordered,
        ),
        (
            vec![TextEdit::insert(3, "a"), TextEdit::insert(3, "b")],
            EditError::Overlap,
        ),
        (
            vec![TextEdit::replace(0, 6, "a"), TextEdit::replace(3, 7, "b")],
            EditError::Overlap,
        ),
    ] {
        let mut scratch = SmallVec::new();
        assert_eq!(
            TextEdit::checked_plan(snapshot(SOURCE), BODY, BODY_START, &edits, &mut scratch)
                .unwrap_err(),
            expected
        );
        if edits.len() == 1 {
            assert!(!scratch.spilled(), "invalid first ranges must not allocate");
        }
    }
}

#[test]
fn empty_plans_still_validate_the_body_and_reusing_scratch_drops_previous_edits() {
    let frame = snapshot(SOURCE);
    let fix = Fix::new("replace", TextEdit::replace(0, 2, "β"));
    let mut scratch = SmallVec::new();
    assert_eq!(
        fix.checked_plan(frame, BODY, BODY_START, &mut scratch)
            .unwrap()
            .edits()
            .len(),
        1
    );
    assert!(
        TextEdit::checked_plan(frame, BODY, BODY_START, &[], &mut scratch)
            .unwrap()
            .edits()
            .is_empty()
    );
    for (body, start) in [(BODY, 6), (BODY, usize::MAX), ("different", BODY_START)] {
        assert!(TextEdit::checked_plan(frame, body, start, &[], &mut scratch).is_err());
    }
}

#[test]
fn plans_beyond_inline_storage_keep_every_edit_and_reuse_the_heap_buffer() {
    let frame = snapshot(SOURCE);
    let fix = Fix::with_edits(
        "five insertions",
        [0, 2, 3, 6, 9]
            .into_iter()
            .zip(["1", "2", "3", "4", "5"])
            .map(|(offset, text)| TextEdit::insert(offset, text))
            .collect(),
    );
    let next = Fix::new("reuse", TextEdit::replace(0, 2, "β"));
    let mut scratch = SmallVec::new();
    let plan = fix
        .checked_plan(frame, BODY, BODY_START, &mut scratch)
        .unwrap();
    assert_eq!(plan.edits().len(), 5);
    assert_eq!(plan.apply(frame).unwrap(), "前\r\n1α2=3雪4;\r\n5尾");
    assert!(scratch.spilled());
    let capacity = scratch.capacity();
    assert_eq!(
        next.checked_plan(frame, BODY, BODY_START, &mut scratch)
            .unwrap()
            .apply(frame)
            .unwrap(),
        "前\r\nβ=雪;\r\n尾"
    );
    assert!(scratch.spilled());
    assert_eq!(scratch.capacity(), capacity);
}
