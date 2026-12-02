//! Independent pre-FX4 LSP policy oracle; no expected result uses the new kernel.
use super::{AuthoredEdit, TextEdit, ordered_edits};
use tower_lsp::lsp_types::{Position, Range};

// Frozen98ac pre-migration implementation, including malformed-position order.
fn original(mut edits: Vec<TextEdit>) -> Option<Vec<TextEdit>> {
    crate::ide::corsa_support::sort_text_edits(&mut edits);
    let mut ordered: Vec<TextEdit> = Vec::new();
    for edit in edits {
        if let Some(previous) = ordered.last_mut() {
            if previous.range == edit.range && edit.range.start == edit.range.end {
                previous.new_text.push_str(&edit.new_text);
                continue;
            }
            if previous.range.end > edit.range.start || previous.range.start == edit.range.start {
                return None;
            }
        }
        ordered.push(edit);
    }
    Some(ordered)
}

fn position(endpoint: u32) -> Position {
    Position::new(endpoint / 2, (endpoint % 2) * 2)
}
fn generated(start: u32, end: u32, text: &str) -> TextEdit {
    TextEdit {
        range: Range::new(position(start), position(end)),
        new_text: text.to_owned(),
    }
}
fn authored(edit: TextEdit) -> AuthoredEdit {
    AuthoredEdit::replace(
        edit.range.start.line * 2 + edit.range.start.character / 2,
        edit.range.end.line * 2 + edit.range.end.character / 2,
        vize_l0::String::from_string_buffer(edit.new_text),
    )
}
fn as_generated(edit: AuthoredEdit) -> TextEdit {
    TextEdit {
        range: Range::new(position(edit.start), position(edit.end)),
        new_text: edit.new_text.into_string(),
    }
}

fn triples(mut compare: impl FnMut(Vec<TextEdit>)) {
    for first in 0..16 {
        for second in 0..16 {
            for third in 0..16 {
                compare(vec![
                    generated(first / 4, first % 4, "α"),
                    generated(second / 4, second % 4, "🌸"),
                    generated(third / 4, third % 4, "雪"),
                ]);
            }
        }
    }
}

#[test]
fn generated_positions_keep_the_frozen_policy_for_all_three_edit_batches() {
    triples(|edits| assert_eq!(ordered_edits(edits.clone()), original(edits)));
    // These generated coordinates are intentionally not converted or admitted
    // as authored UTF8 spans here. The unchanged binding filter still owns that.
}

#[test]
fn authored_bytes_keep_the_frozen_policy_for_all_three_edit_batches() {
    triples(|edits| {
        let expected = original(edits.clone());
        let actual = ordered_edits(edits.into_iter().map(authored).collect())
            .map(|edits| edits.into_iter().map(as_generated).collect::<Vec<_>>());
        assert_eq!(actual, expected);
    });
}

#[test]
fn compacted_insertions_keep_text_order_boundary_refusals_and_later_ranges() {
    for edits in [
        vec![
            generated(1, 1, "a"),
            generated(1, 1, "🌸"),
            generated(1, 2, "z"),
        ],
        vec![
            generated(3, 4, "d"),
            generated(1, 1, "a"),
            generated(1, 1, "🌸"),
            generated(0, 1, "z"),
            generated(4, 4, "!"),
        ],
        vec![
            generated(0, 1, "a"),
            generated(1, 1, "b"),
            generated(1, 1, "雪"),
            generated(3, 4, "c"),
        ],
        vec![],
    ] {
        let expected = original(edits.clone());
        assert_eq!(ordered_edits(edits.clone()), expected);
        assert_eq!(
            ordered_edits(edits.into_iter().map(authored).collect())
                .map(|edits| edits.into_iter().map(as_generated).collect::<Vec<_>>()),
            expected
        );
    }
}
