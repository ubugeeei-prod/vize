use vize_l0::js_string::{JsStringValue, push_js_string_literal, push_js_string_value_literal};
use vize_l0::String;

fn main() {
    let all: Vec<u16> = (0..=u16::MAX).collect();
    let adjacent = [0xd800, 0xd800, 0xdc00, 0xdc00, 0xfffd, 0x0044, 0x0038, 0x0030, 0x0030];
    let mut rows = Vec::new();
    for (id, units) in [("all-code-units", all.as_slice()), ("adjacent-surrogates", adjacent.as_slice())] {
        let value = JsStringValue::Utf16(units);
        assert_eq!(value.as_utf8(), None);
        assert!(value.code_units().eq(units.iter().copied()));
        let mut literal = String::default();
        push_js_string_value_literal(&mut literal, value);
        rows.push(serde_json::json!({"id":id,"literal":literal}));
    }
    for text in ["", "雪😀", "�D800", "\u{2028}\u{2029}", "\0\u{01}\"\\\n\r\t"] {
        let value = JsStringValue::Utf8(text);
        assert_eq!(value.as_utf8(), Some(text));
        let utf16: Vec<u16> = text.encode_utf16().collect();
        assert_eq!(value, JsStringValue::Utf16(&utf16));
        assert!(value.code_units().eq(utf16));
        let mut original = String::from("prefix");
        let mut semantic = String::from("prefix");
        push_js_string_literal(&mut original, text);
        push_js_string_value_literal(&mut semantic, value);
        assert_eq!(semantic, original);
    }
    assert_ne!(JsStringValue::Utf8("�"), JsStringValue::Utf16(&[0xd800]));
    println!("{}", serde_json::to_string(&rows).unwrap());
}
