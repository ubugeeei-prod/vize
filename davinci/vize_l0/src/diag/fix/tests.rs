use super::{Fix, TextEdit};
use alloc::vec;

#[test]
fn owned_fix_constructors_preserve_the_complete_public_json_bytes() {
    let fix = Fix::with_edits(
        "雪🌸",
        vec![
            TextEdit::new(1, 3, "α"),
            TextEdit::insert(4, "🌸"),
            TextEdit::delete(5, 7),
            TextEdit::replace(8, 9, "end"),
        ],
    );
    assert_eq!(
        serde_json::to_string(&fix).unwrap(),
        r#"{"message":"雪🌸","edits":[{"start":1,"end":3,"new_text":"α"},{"start":4,"end":4,"new_text":"🌸"},{"start":5,"end":7,"new_text":""},{"start":8,"end":9,"new_text":"end"}]}"#,
    );
    assert_eq!(
        serde_json::to_string(&Fix::new("one", TextEdit::insert(0, "x"))).unwrap(),
        r#"{"message":"one","edits":[{"start":0,"end":0,"new_text":"x"}]}"#,
    );
}

#[test]
fn historical_single_fix_keeps_equal_offsets_overlaps_and_current_buffer_bounds() {
    let cases = [
        (
            "ab",
            vec![TextEdit::insert(1, "first"), TextEdit::insert(1, "second")],
            "asecondfirstb",
        ),
        (
            "abcd",
            vec![TextEdit::replace(1, 3, "X"), TextEdit::replace(2, 4, "Y")],
            "aX",
        ),
        // The second span becomes valid only after the first insertion.
        (
            "ab",
            vec![TextEdit::insert(1, "abcdef"), TextEdit::replace(0, 6, "Z")],
            "Zfb",
        ),
        // The second span is skipped because the first edit shortened the buffer.
        (
            "ab",
            vec![TextEdit::delete(1, 2), TextEdit::replace(0, 2, "X")],
            "a",
        ),
        (
            "雪🌸",
            vec![
                TextEdit::replace(3, 7, "x"),
                TextEdit::insert(99, "ignored"),
            ],
            "雪x",
        ),
        ("unchanged", vec![], "unchanged"),
    ];
    for (source, edits, expected) in cases {
        let fix = Fix::with_edits("compatibility", edits);
        let before = serde_json::to_string(&fix).unwrap();
        assert_eq!(fix.apply(source), expected);
        assert_eq!(
            serde_json::to_string(&fix).unwrap(),
            before,
            "application must not reorder or consume public edits"
        );
    }
}

#[test]
fn historical_single_fix_keeps_reversed_and_non_utf8_in_bounds_panics() {
    for (source, edit) in [
        ("abc", TextEdit::replace(2, 1, "x")),
        ("雪x", TextEdit::replace(1, 2, "x")),
    ] {
        let fix = Fix::new("invalid", edit);
        let actual = std::panic::catch_unwind(|| fix.apply(source));
        assert!(
            actual.is_err(),
            "historical in-bounds malformed edit must still panic"
        );
    }
}
