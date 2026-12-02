//! Copy an ordinary JavaScript string literal's semantic value into the output arena.
//!
//! OXC's `lone_surrogates` bit is authoritative. Only flagged values use its
//! U+FFFD plus four hexadecimal digits carrier; unflagged marker-looking text
//! remains literal. This adapter performs no JSX entity or whitespace cooking.

#[cfg(test)]
mod tests;

use alloc::vec::Vec;
use oxc_ast::ast::StringLiteral;
use vize_l0::Allocator;
use vize_l0::js_string::JsStringValue;

/// Malformed internal OXC carrier data, rather than an authored-string refusal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InvalidStringCarrier {
    /// UTF-8 byte offset of the marker in the internal carrier.
    pub offset: usize,
    pub kind: InvalidStringCarrierKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InvalidStringCarrierKind {
    TruncatedEscape,
    NonHexEscape,
}

/// Preserve the already-parsed JavaScript value independently of its AST arena.
/// The flag is never inferred from marker-looking bytes in `literal.value`.
pub fn from_js_literal<'a>(
    arena: &'a Allocator,
    literal: &StringLiteral<'_>,
) -> Result<JsStringValue<'a>, InvalidStringCarrier> {
    let encoded = literal.value.as_str();
    if !literal.lone_surrogates {
        return Ok(JsStringValue::Utf8(arena.alloc_str(encoded)));
    }
    let mut units = Vec::with_capacity(encoded.len());
    let mut characters = encoded.chars();
    loop {
        let offset = encoded.len() - characters.as_str().len();
        let Some(character) = characters.next() else {
            break;
        };
        if character != '\u{fffd}' {
            let mut buffer = [0_u16; 2];
            units.extend_from_slice(character.encode_utf16(&mut buffer));
            continue;
        }
        let mut unit = 0_u16;
        for _ in 0..4 {
            let character = characters.next().ok_or(InvalidStringCarrier {
                offset,
                kind: InvalidStringCarrierKind::TruncatedEscape,
            })?;
            let digit = hex_digit(character).ok_or(InvalidStringCarrier {
                offset,
                kind: InvalidStringCarrierKind::NonHexEscape,
            })?;
            // Four hexadecimal digits construct exactly one u16 code unit.
            unit = (unit << 4) | digit;
        }
        units.push(unit);
    }
    Ok(JsStringValue::Utf16(
        arena.as_oxc().alloc_slice_copy(&units),
    ))
}

fn hex_digit(character: char) -> Option<u16> {
    match character {
        '0'..='9' => Some(character as u16 - u16::from(b'0')),
        'a'..='f' => Some(character as u16 - u16::from(b'a') + 10),
        'A'..='F' => Some(character as u16 - u16::from(b'A') + 10),
        _ => None,
    }
}
