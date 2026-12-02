//! Expected values come from the independently executed pinned Babel/Vue oracle.

use super::{NumericEntityRange, cook_quoted};
use vize_l0::Allocator;
use vize_l0::js_string::JsStringValue;

#[test]
fn identity_preserves_the_original_borrow_without_arena_storage() {
    let arena = Allocator::new();
    for raw in [
        "plain 🐈",
        "&copy",
        "&copyx",
        "&copy=",
        "&fjlig;",
        "&NotEqualTilde;",
        "&COPY;",
    ] {
        let before = arena.allocated_bytes();
        let JsStringValue::Utf8(value) = cook_quoted(&arena, raw).unwrap() else {
            panic!("identity must be UTF-8");
        };
        assert!(core::ptr::eq(value, raw));
        assert_eq!(arena.allocated_bytes(), before);
    }
}

#[test]
fn exact_named_table_and_single_decode_do_not_apply_html5_recovery() {
    let arena = Allocator::new();
    for (raw, expected) in [
        ("&amp;", "&"),
        ("&amp;amp;", "&amp;"),
        ("&amp;copy;", "&copy;"),
        ("&copy;&apos;&thetasym;&notin;", "©'ϑ∉"),
        ("&NotEqualTilde;&fjlig;", "&NotEqualTilde;&fjlig;"),
        ("&notit;", "&notit;"),
    ] {
        assert_eq!(
            cook_quoted(&arena, raw).unwrap(),
            JsStringValue::Utf8(expected),
            "{raw}"
        );
    }
}

#[test]
fn numeric_decimal_and_lowercase_x_hex_preserve_exact_javascript_units() {
    let arena = Allocator::new();
    for (raw, expected) in [
        ("&#65;", "A"),
        ("&#00065;", "A"),
        ("&#x4a;&#x4A;", "JJ"),
        ("&#0;&#x0;", "\0\0"),
        ("&#128;&#x80;", "\u{80}\u{80}"),
        ("&#xFFFE;&#xFFFF;&#xFDD0;", "\u{fffe}\u{ffff}\u{fdd0}"),
        ("&#x1F600;", "😀"),
        ("&#x10FFFF;", "\u{10ffff}"),
    ] {
        assert_eq!(
            cook_quoted(&arena, raw).unwrap(),
            JsStringValue::Utf8(expected),
            "{raw}"
        );
    }
    for raw in [
        "&#X41;", "&#65", "&#x41", "&#;", "&#x;", "&#-1;", "&#+65;", "&#x-1;", "&#x1_0;", "&#65a;",
        "&#x41g;",
    ] {
        assert_eq!(
            cook_quoted(&arena, raw).unwrap(),
            JsStringValue::Utf8(raw),
            "{raw}"
        );
    }
}

#[test]
fn lone_surrogates_are_arena_owned_utf16_and_pairs_can_be_utf8() {
    let arena = Allocator::new();
    let value = cook_quoted(&arena, "before&#xD800;after&#xDFFF;").unwrap();
    let JsStringValue::Utf16(units) = value else {
        panic!("lone units must remain UTF-16")
    };
    let expected: [u16; 13] = [
        98, 101, 102, 111, 114, 101, 0xd800, 97, 102, 116, 101, 114, 0xdfff,
    ];
    assert_eq!(units, &expected);
    assert_eq!(
        cook_quoted(&arena, "&#xD83D;&#xDE00;").unwrap(),
        JsStringValue::Utf8("😀")
    );
}

#[test]
fn completed_out_of_range_numeric_entities_have_a_typed_lossless_error() {
    let arena = Allocator::new();
    let raw = "a&#x110000;b";
    assert_eq!(
        cook_quoted(&arena, raw),
        Err(NumericEntityRange {
            literal: "&#x110000;",
            start: 1,
            end: 11
        })
    );
    for raw in [
        "&#1114112;",
        "&#999999999999999999999999999999999999999999;",
    ] {
        let error = cook_quoted(&arena, raw).unwrap_err();
        assert_eq!(error.literal, raw);
        assert_eq!((error.start, error.end), (0, raw.len()));
    }
    for raw in ["&#x110000", "&#1114112", "&#x110000g;"] {
        assert_eq!(cook_quoted(&arena, raw).unwrap(), JsStringValue::Utf8(raw));
    }
}

#[test]
fn vue_folding_runs_after_entity_decode_and_preserves_other_whitespace() {
    let arena = Allocator::new();
    for (raw, expected) in [
        ("&#10;", ""),
        ("&#13;", ""),
        ("A&#10;B", "A B"),
        ("A&#13;B", "A B"),
        ("A&#9;B", "A B"),
        ("&#9;", " "),
        (" \t ", "   "),
        ("\n  a  \r\n\t b\t\n", "a b"),
        ("&#x2028;&#x2029;", "\u{2028}\u{2029}"),
    ] {
        assert_eq!(
            cook_quoted(&arena, raw).unwrap(),
            JsStringValue::Utf8(expected),
            "{raw:?}"
        );
    }
    assert_eq!(
        cook_quoted(&arena, "a&#xD800;&#10;b")
            .unwrap()
            .code_units()
            .collect::<alloc::vec::Vec<_>>(),
        [97, 0xd800, 32, 98]
    );
}

#[test]
fn unicode_prefixes_and_crlf_boundaries_preserve_complete_content() {
    let arena = Allocator::new();
    for (raw, expected) in [
        ("π&bogus;🐈&amp;Ω", "π&bogus;🐈&Ω"),
        ("&😀abc;&amp;", "&😀abc;&"),
        ("🐈&amp;amp;𐀀", "🐈&amp;𐀀"),
        ("π&#x110000", "π&#x110000"),
        ("\r\n \tα \r \tβ\r\n", "α β"),
        ("x\r\n\r\ny", "x y"),
        ("\r\n\r\n", ""),
    ] {
        assert_eq!(
            cook_quoted(&arena, raw).unwrap(),
            JsStringValue::Utf8(expected),
            "{raw:?}"
        );
    }
    let raw = "π&#x110000;";
    assert_eq!(
        cook_quoted(&arena, raw),
        Err(NumericEntityRange {
            literal: "&#x110000;",
            start: 2,
            end: 12,
        })
    );
}
