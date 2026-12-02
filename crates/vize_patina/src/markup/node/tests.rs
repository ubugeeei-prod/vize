use super::MarkupText;
use crate::markup::{L2Markup, LintInput, l2::children};
use vize_l0::Allocator;
use vize_l2::op::Op;

fn text<'a>(document: &'a L2Markup<'a>) -> MarkupText<'a> {
    let Some(Op::Element(element)) = document.root.ops.first() else {
        panic!("fixture has one paragraph");
    };
    let Some(Op::Text(text)) = element.children.ops.first() else {
        panic!("fixture has one static text op");
    };
    children::text_node(document, text)
}

#[test]
fn range_and_literal_significance_do_not_materialize_entity_text() {
    let source = "<p>日本語😀 &amp; text</p>";
    let allocator = Allocator::new();
    let input = LintInput::lower(&allocator, source);
    let document = input.markup();
    let before = allocator.allocated_bytes();
    let text = text(&document);
    assert_eq!(text.range().start, 3);
    assert_eq!(text.range().end, source.len() as u32 - 4);
    assert!(text.is_significant());
    assert_eq!(allocator.allocated_bytes(), before);
    assert_eq!(text.content(), "日本語😀 & text");
    assert!(allocator.allocated_bytes() > before);
}

#[test]
fn deferred_text_preserves_decoding_and_entity_only_whitespace() {
    for (source, expected, significant) in [
        ("&#32;&#9;", " \t", false),
        (" &nbsp; ", " \u{a0} ", false),
        ("&#x1f600;", "😀", true),
        ("&#xD800;", "\u{fffd}", true),
        ("&unknown;", "&unknown;", true),
        ("&amp;#40;", "(", true),
        ("&timesX", "×X", true),
        ("&fjlig;", "fj", true),
        ("&NotEqualTilde;", "≂̸", true),
    ] {
        let source = format!("<p>{source}</p>");
        let allocator = Allocator::new();
        let input = LintInput::lower(&allocator, &source);
        let document = input.markup();
        let text = text(&document);
        assert_eq!(text.is_significant(), significant, "{source}");
        assert_eq!(text.content(), expected, "{source}");
    }
}
