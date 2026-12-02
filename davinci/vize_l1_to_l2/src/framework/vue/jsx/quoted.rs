//! Cook authored JSX quoted attribute content for the Vue JSX producer.
//!
//! Input is the checked source between a JSX attribute's quotes, never an
//! ordinary JavaScript string literal's `.value`. Decode entities once, then
//! apply the Vue JSX plugin's text folding. This policy stays below neutral L2.

mod entities;
#[cfg(test)]
mod tests;

use alloc::vec::Vec;
use vize_l0::js_string::JsStringValue;
use vize_l0::{Allocator, String};

/// A complete numeric entity rejected by JavaScript `String.fromCodePoint`.
/// Byte offsets are relative to the authored, unquoted input. Keep the exact
/// literal even when its digits exceed any machine integer's range.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NumericEntityRange<'a> {
    pub literal: &'a str,
    pub start: usize,
    pub end: usize,
}

/// Return exact JavaScript code units, owned by `arena` when changed.
/// Identity text reuses `raw`, allowing the fact owner to omit an override.
/// No HTML recovery, Windows-1252 remapping, or second entity pass is applied.
pub fn cook_quoted<'a>(
    arena: &'a Allocator,
    raw: &'a str,
) -> Result<JsStringValue<'a>, NumericEntityRange<'a>> {
    if !raw
        .bytes()
        .any(|byte| matches!(byte, b'&' | b'\t' | b'\r' | b'\n'))
    {
        return Ok(JsStringValue::Utf8(raw));
    }
    let mut decoded: Option<Vec<u16>> = None;
    let mut characters = raw.chars();
    let mut prefix_characters = 0;
    loop {
        let remaining = characters.as_str();
        let Some(character) = characters.next() else {
            break;
        };
        if character == '&'
            && let Some((after, value)) = entity(remaining, raw.len() - remaining.len())?
        {
            let units = decoded.get_or_insert_with(|| {
                let mut units = Vec::with_capacity(raw.len());
                for character in raw.chars().take(prefix_characters) {
                    push_character(&mut units, character);
                }
                units
            });
            value.push(units);
            characters = after;
            continue;
        }
        if let Some(units) = &mut decoded {
            push_character(units, character);
        } else {
            prefix_characters += 1;
        }
    }
    let mut units = match decoded {
        Some(units) => units,
        None if !raw
            .bytes()
            .any(|byte| matches!(byte, b'\t' | b'\r' | b'\n')) =>
        {
            return Ok(JsStringValue::Utf8(raw));
        }
        None => raw.encode_utf16().collect(),
    };
    if units.iter().any(|&unit| matches!(unit, 9 | 10 | 13)) {
        units = fold_lines(&units);
    }
    if units.iter().copied().eq(raw.encode_utf16()) {
        return Ok(JsStringValue::Utf8(raw));
    }
    let mut utf8 = String::default();
    for decoded in core::char::decode_utf16(units.iter().copied()) {
        match decoded {
            Ok(character) => utf8.push(character),
            Err(_) => {
                return Ok(JsStringValue::Utf16(
                    arena.as_oxc().alloc_slice_copy(&units),
                ));
            }
        }
    }
    Ok(JsStringValue::Utf8(arena.alloc_str(&utf8)))
}

fn push_character(output: &mut Vec<u16>, character: char) {
    let mut units = [0_u16; 2];
    output.extend_from_slice(character.encode_utf16(&mut units));
}

enum Entity {
    Unit(u16),
    Point(u32),
}

impl Entity {
    fn push(self, output: &mut Vec<u16>) {
        match self {
            Self::Unit(unit) => output.push(unit),
            Self::Point(point) if point <= 0xffff => output.push(point as u16),
            Self::Point(point) => {
                let supplementary = point - 0x10000;
                output.push(0xd800 + (supplementary >> 10) as u16);
                output.push(0xdc00 + (supplementary & 0x3ff) as u16);
            }
        }
    }
}

fn entity(
    raw: &str,
    start: usize,
) -> Result<Option<(core::str::Chars<'_>, Entity)>, NumericEntityRange<'_>> {
    let Some(after_ampersand) = raw.strip_prefix('&') else {
        return Ok(None);
    };
    if let Some(after_hash) = after_ampersand.strip_prefix('#') {
        let (radix, digits) = match after_hash.strip_prefix('x') {
            Some(hexadecimal) => (16, hexadecimal),
            None => (10, after_hash),
        };
        let mut characters = digits.chars();
        let mut digit_count = 0;
        let mut value = 0_u32;
        let mut parsed = None;
        for character in characters.by_ref() {
            if let Some(digit) = digit(character, radix) {
                // Preserve range failure without overflow, including huge runs.
                value = value.saturating_mul(radix).saturating_add(digit);
                digit_count += 1;
            } else if character == ';' && digit_count != 0 {
                if value <= 0x10ffff {
                    parsed = Some(Entity::Point(value));
                    break;
                }
                // The scanner just consumed the first semicolon, so this
                // nonempty prefix is the whole authored numeric entity.
                if let Some(literal) = raw.split_inclusive(';').next() {
                    return Err(NumericEntityRange {
                        literal,
                        start,
                        end: start + literal.len(),
                    });
                }
                break;
            } else {
                break;
            }
        }
        return Ok(parsed.map(|value| (characters, value)));
    }
    // Babel tests at most ten positions, including the semicolon. All 253
    // admitted names are ASCII and at most eight units, but unknown input can
    // contain arbitrary Unicode. Count UTF-16 units as its scanner does.
    let mut count = 0;
    let mut characters = after_ampersand.chars();
    let mut parsed = None;
    for character in characters.by_ref() {
        if count >= 10 {
            break;
        }
        if character == ';' {
            // A split is requested only after bounded scanning found it.
            if let Some((name, _)) = after_ampersand.split_once(';') {
                parsed = entities::lookup(name).map(Entity::Unit);
            }
            break;
        }
        count += character.len_utf16();
    }
    Ok(parsed.map(|value| (characters, value)))
}

fn digit(character: char, radix: u32) -> Option<u32> {
    match character {
        '0'..='9' => Some(u32::from(character) - u32::from('0')),
        'a'..='f' if radix == 16 => Some(u32::from(character) - u32::from('a') + 10),
        'A'..='F' if radix == 16 => Some(u32::from(character) - u32::from('A') + 10),
        _ => None,
    }
}

/// Vue's `transformText`: split only CRLF/LF/CR, replace tabs, trim internal
/// line margins, and separate nonempty lines up to the last significant line.
fn fold_lines(input: &[u16]) -> Vec<u16> {
    let mut last_line = 0;
    let mut last_nonempty = 0;
    for (index, line) in Lines::new(input).enumerate() {
        last_line = index;
        if line.iter().any(|&unit| !matches!(unit, 9 | 32)) {
            last_nonempty = index;
        }
    }
    let mut output = Vec::with_capacity(input.len());
    for (index, mut line) in Lines::new(input).enumerate() {
        if index != 0 {
            while let Some((&unit, rest)) = line.split_first() {
                if !matches!(unit, 9 | 32) {
                    break;
                }
                line = rest;
            }
        }
        if index != last_line {
            while let Some((&unit, rest)) = line.split_last() {
                if !matches!(unit, 9 | 32) {
                    break;
                }
                line = rest;
            }
        }
        if !line.is_empty() {
            output.extend(line.iter().map(|&unit| if unit == 9 { 32 } else { unit }));
            if index != last_nonempty {
                output.push(32);
            }
        }
    }
    output
}

struct Lines<'a> {
    remaining: Option<&'a [u16]>,
}

impl<'a> Lines<'a> {
    const fn new(input: &'a [u16]) -> Self {
        Self {
            remaining: Some(input),
        }
    }
}

impl<'a> Iterator for Lines<'a> {
    type Item = &'a [u16];

    fn next(&mut self) -> Option<Self::Item> {
        let remaining = self.remaining.take()?;
        let mut parts = remaining.splitn(2, |&unit| matches!(unit, 10 | 13));
        let line = parts.next()?;
        self.remaining = parts.next().map(|rest| {
            if remaining.get(line.len()) == Some(&13)
                && let Some(after_lf) = rest.strip_prefix(&[10])
            {
                return after_lf;
            }
            rest
        });
        Some(line)
    }
}
