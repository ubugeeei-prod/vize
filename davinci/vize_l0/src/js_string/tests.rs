use super::*;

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

#[cfg(feature = "js-string-values")]
#[test]
fn semantic_utf8_values_preserve_existing_literal_bytes() {
    for text in [
        "",
        "雪😀",
        "\u{fffd}D800",
        "\u{2028}\u{2029}",
        "\0\u{01}\"\\\n\r\t",
    ] {
        let mut original = String::from("prefix");
        push_js_string_literal(&mut original, text);
        let mut semantic = String::from("prefix");
        push_js_string_value_literal(&mut semantic, JsStringValue::Utf8(text));
        assert_eq!(semantic, original);
        assert!(
            JsStringValue::Utf8(text)
                .code_units()
                .eq(text.encode_utf16())
        );
    }
}

#[cfg(feature = "js-string-values")]
#[test]
fn semantic_utf16_keeps_lone_units_pairs_and_replacement_characters_distinct() {
    let units = [
        0xd800, 0x0041, 0xdc00, 0xd83d, 0xde00, 0xfffd, 0x0000, 0x000a, 0x0080,
    ];
    let value = JsStringValue::Utf16(&units);
    assert_eq!(value.as_utf8(), None);
    assert!(value.code_units().eq(units));
    let mut output = String::default();
    push_js_string_value_literal(&mut output, value);
    assert_eq!(output.as_str(), "\"\\ud800A\\udc00😀�\\u0000\\n\u{0080}\"");
    assert_eq!(
        JsStringValue::Utf8("😀�"),
        JsStringValue::Utf16(&[0xd83d, 0xde00, 0xfffd])
    );
    assert_ne!(JsStringValue::Utf8("�"), JsStringValue::Utf16(&[0xd800]));
}

#[cfg(feature = "js-string-values")]
#[test]
fn semantic_literals_publish_exact_code_units_for_runtime_oracle() {
    let all_units = helpers::all_code_units();
    let adversarial = [
        0xd800, 0xd800, 0xdc00, 0xdc00, 0xfffd, 0x0044, 0x0038, 0x0030, 0x0030,
    ];
    let mut rows = helpers::literal_rows();
    for (id, units) in [
        ("all-code-units", all_units.as_slice()),
        ("adjacent-surrogates", adversarial.as_slice()),
    ] {
        let mut literal = String::default();
        push_js_string_value_literal(&mut literal, JsStringValue::Utf16(units));
        rows.push(serde_json::json!({ "id": id, "units": units, "literal": literal }));
    }
    assert_eq!(rows.len(), 2);
    if let Some(destination) = std::env::var_os("VIZE_JS_STRING_OUTPUT") {
        std::fs::write(destination, serde_json::to_vec(&rows).unwrap()).unwrap();
    }
}

#[cfg(feature = "js-string-values")]
#[cfg(test)]
mod helpers {
    pub fn all_code_units() -> std::vec::Vec<u16> {
        (0..=u16::MAX).collect()
    }

    pub fn literal_rows() -> std::vec::Vec<serde_json::Value> {
        std::vec::Vec::new()
    }
}
