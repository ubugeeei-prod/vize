//! The radix of an original BigInt literal, read from its retained raw spelling
//! with the prefixes the parser's lexer accepts.

use oxc_ast::ast::BigIntLiteral;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BigintBase {
    Decimal,
    Binary,
    Octal,
    Hex,
}

pub(crate) fn bigint_base(literal: &BigIntLiteral<'_>) -> BigintBase {
    let raw = literal
        .raw
        .expect("a parsed BigInt retains its raw spelling");
    match raw.as_str().as_bytes().get(..2) {
        Some(b"0b" | b"0B") => BigintBase::Binary,
        Some(b"0o" | b"0O") => BigintBase::Octal,
        Some(b"0x" | b"0X") => BigintBase::Hex,
        _ => BigintBase::Decimal,
    }
}
