use super::*;
use crate::legacy_lossy;

#[test]
fn escapes_js_string_literal_controls() {
    let mut output = String::default();
    push_js_string_literal(&mut output, "a\"b\\c\n\u{01}");
    assert_eq!(output.as_str(), r#""a\"b\\c\n\u0001""#);
}

#[test]
fn ascii_between_original_segments() {
    for byte in 0..=127 {
        let input = [b'Z', byte, b'Q'];
        let value = core::str::from_utf8(&input).unwrap();
        let mut output = String::from("P");
        push_js_string_literal(&mut output, value);
        let literal = output.strip_prefix('P').unwrap();
        assert_eq!(literal, serde_json::to_string(value).unwrap());
        assert_eq!(
            serde_json::from_str::<Box<str>>(literal).unwrap().as_ref(),
            value
        );
    }
}

#[test]
fn legacy_lossy_spells_lone_surrogates_as_the_earlier_parser_did() {
    let allocator = oxc_allocator::Allocator::default();
    let mut builder = oxc_str::JSStrBuilder::new_in(&&allocator);
    builder.push('a');
    builder.push_code_unit(0xD800);
    builder.push('\u{FFFD}');
    builder.push_code_unit(0xDFFF);
    let value = builder.into_js_str();
    assert_eq!(value.as_str(), None);
    assert_eq!(
        legacy_lossy(value).as_str(),
        "a\u{FFFD}d800\u{FFFD}fffd\u{FFFD}dfff"
    );
}
