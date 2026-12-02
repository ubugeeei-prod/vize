#![expect(
    clippy::unwrap_used,
    reason = "the repeated original fixture must contain its own UTF-8 marker"
)]
use super::parse;
use vize_l0::{Allocator, Span, String};

#[test]
fn borrowed_coordinates_follow_actual_repeated_utf8_slice_not_equal_foreign_text() {
    let source = String::from("export const first = 'é😀'; export const second = 'é😀';");
    let allocator = Allocator::new();
    let module = parse(&allocator, &source);
    assert!(module.is_clean());
    let second = source.rfind("é😀").unwrap();
    let actual = &source[second..second + "é😀".len()];
    assert_eq!(
        module.borrowed_source_span(actual),
        Some(Span::new(second as u32, (second + actual.len()) as u32))
    );
    let foreign = alloc::string::String::from("é😀");
    assert_eq!(module.borrowed_source_span(&foreign), None);
    assert_eq!(module.borrowed_source_span(""), None);
}
