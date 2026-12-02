use super::{InvalidStringCarrier, InvalidStringCarrierKind, from_js_literal};
use oxc_ast::ast::{Expression, Statement, StringLiteral};
use oxc_ast::builder::AstBuilder;
use oxc_parser::Parser;
use oxc_span::{SourceType, Span};
use vize_l0::Allocator;
use vize_l0::js_string::JsStringValue;

fn literal<'a>(input: &'a Allocator, encoded: &str, flagged: bool) -> StringLiteral<'a> {
    StringLiteral::new_with_lone_surrogates(
        Span::new(0, 0),
        input.as_oxc().alloc_str(encoded),
        None,
        flagged,
        &AstBuilder::new(input.as_oxc()),
    )
}

#[test]
fn unflagged_marker_looking_text_is_copied_without_decoding_or_input_borrow() {
    let output = Allocator::new();
    let value = {
        let input = Allocator::new();
        let node = literal(&input, "π\u{fffd}d800\u{fffd}fffd&amp;amp;\t\n", false);
        let value = from_js_literal(&output, &node).unwrap();
        assert!(!core::ptr::eq(
            value.as_utf8().unwrap(),
            node.value.as_str()
        ));
        value
    };
    assert_eq!(
        value,
        JsStringValue::Utf8("π\u{fffd}d800\u{fffd}fffd&amp;amp;\t\n")
    );
}

#[test]
fn flagged_lone_units_survive_the_input_arena_and_keep_surrounding_text() {
    let output = Allocator::new();
    let value = {
        let input = Allocator::new();
        from_js_literal(
            &output,
            &literal(&input, "a\u{fffd}d800b\u{fffd}DFFF", true),
        )
        .unwrap()
    };
    assert!(matches!(value, JsStringValue::Utf16(_)));
    assert_eq!(
        value.code_units().collect::<alloc::vec::Vec<_>>(),
        [97, 0xd800, 98, 0xdfff]
    );
}

#[test]
fn flagged_carrier_pairs_and_ordinary_supplementary_characters_keep_the_same_units() {
    let input = Allocator::new();
    let output = Allocator::new();
    for encoded in ["\u{fffd}d83d\u{fffd}de00", "😀"] {
        assert_eq!(
            from_js_literal(&output, &literal(&input, encoded, true)).unwrap(),
            JsStringValue::Utf8("😀")
        );
    }
}

#[test]
fn flagged_controls_and_entity_looking_bytes_are_neither_decoded_nor_folded() {
    let input = Allocator::new();
    let output = Allocator::new();
    let value =
        from_js_literal(&output, &literal(&input, "\u{fffd}d800\0\t\n\r&amp;", true)).unwrap();
    assert_eq!(
        value.code_units().collect::<alloc::vec::Vec<_>>(),
        [0xd800, 0, 9, 10, 13, 38, 97, 109, 112, 59]
    );
    let control_carrier =
        from_js_literal(&output, &literal(&input, "\u{fffd}0000\u{fffd}0009", true)).unwrap();
    assert_eq!(
        control_carrier.code_units().collect::<alloc::vec::Vec<_>>(),
        [0, 9]
    );
}

#[test]
fn escaped_actual_replacement_character_is_decoded_once() {
    let input = Allocator::new();
    let output = Allocator::new();
    let value = from_js_literal(
        &output,
        &literal(&input, "\u{fffd}fffdfffd\u{fffd}d800", true),
    )
    .unwrap();
    assert_eq!(
        value.code_units().collect::<alloc::vec::Vec<_>>(),
        [0xfffd, 102, 102, 102, 100, 0xd800]
    );
}

#[test]
fn actual_parser_carrier_roundtrip_preserves_lones_pairs_controls_and_replacement() {
    let output = Allocator::new();
    let value = {
        let input = Allocator::new();
        let parsed = Parser::new(
            input.as_oxc(),
            r#"const value = "\uD800\uFFFD\uD83D\uDE00\u0000\t\n";"#,
            SourceType::mjs(),
        )
        .parse();
        assert!(parsed.diagnostics.is_empty());
        let Some(Statement::VariableDeclaration(declaration)) = parsed.program.body.first() else {
            panic!("declaration")
        };
        let Some(Expression::StringLiteral(node)) = declaration
            .declarations
            .first()
            .and_then(|item| item.init.as_ref())
        else {
            panic!("string literal")
        };
        assert!(node.lone_surrogates);
        from_js_literal(&output, node).unwrap()
    };
    assert_eq!(
        value.code_units().collect::<alloc::vec::Vec<_>>(),
        [0xd800, 0xfffd, 0xd83d, 0xde00, 0, 9, 10]
    );
}

#[test]
fn only_malformed_flagged_internal_escapes_produce_typed_errors() {
    let input = Allocator::new();
    let output = Allocator::new();
    for (encoded, expected) in [
        (
            "πX\u{fffd}12",
            InvalidStringCarrier {
                offset: 3,
                kind: InvalidStringCarrierKind::TruncatedEscape,
            },
        ),
        (
            "\u{fffd}d80z",
            InvalidStringCarrier {
                offset: 0,
                kind: InvalidStringCarrierKind::NonHexEscape,
            },
        ),
        (
            "\u{fffd}😀00",
            InvalidStringCarrier {
                offset: 0,
                kind: InvalidStringCarrierKind::NonHexEscape,
            },
        ),
    ] {
        assert_eq!(
            from_js_literal(&output, &literal(&input, encoded, true)),
            Err(expected)
        );
        assert_eq!(
            from_js_literal(&output, &literal(&input, encoded, false)).unwrap(),
            JsStringValue::Utf8(encoded)
        );
    }
}
