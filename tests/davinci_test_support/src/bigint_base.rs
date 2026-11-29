//! The radix of an original BigInt literal, read from its retained raw spelling
//! with the prefixes the parser's lexer accepts.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BigintBase {
    Decimal,
    Binary,
    Octal,
    Hex,
}

pub fn bigint_base(raw: &str) -> BigintBase {
    match raw.as_bytes().get(..2) {
        Some(b"0b" | b"0B") => BigintBase::Binary,
        Some(b"0o" | b"0O") => BigintBase::Octal,
        Some(b"0x" | b"0X") => BigintBase::Hex,
        _ => BigintBase::Decimal,
    }
}
