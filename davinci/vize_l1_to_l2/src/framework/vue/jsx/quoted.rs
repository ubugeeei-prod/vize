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
    let mut cursor = 0;
    let mut chunk = 0;
    while let Some(offset) = raw.as_bytes()[cursor..]
        .iter()
        .position(|&byte| byte == b'&')
    {
        let start = cursor + offset;
        if let Some((end, value)) = entity(raw, start)? {
            let units = decoded.get_or_insert_with(|| Vec::with_capacity(raw.len()));
            units.extend(raw[chunk..start].encode_utf16());
            value.push(units);
            chunk = end;
            cursor = end;
        } else {
            cursor = start + 1;
        }
    }
    let mut units = match decoded {
        Some(mut units) => {
            units.extend(raw[chunk..].encode_utf16());
            units
        }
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
    let mut utf8 = String::new();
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

fn entity(raw: &str, start: usize) -> Result<Option<(usize, Entity)>, NumericEntityRange<'_>> {
    let bytes = raw.as_bytes();
    let mut cursor = start + 1;
    if bytes.get(cursor) == Some(&b'#') {
        cursor += 1;
        let radix = if bytes.get(cursor) == Some(&b'x') {
            cursor += 1;
            16
        } else {
            10
        };
        let digits = cursor;
        let mut value = 0_u32;
        while let Some(digit) = bytes.get(cursor).and_then(|&byte| digit(byte, radix)) {
            // Saturation preserves range failure without overflowing on hostile
            // digit runs; incomplete entities still remain literal below.
            value = value.saturating_mul(radix).saturating_add(digit);
            cursor += 1;
        }
        if cursor == digits || bytes.get(cursor) != Some(&b';') {
            return Ok(None);
        }
        let end = cursor + 1;
        if value > 0x10ffff {
            return Err(NumericEntityRange {
                literal: &raw[start..end],
                start,
                end,
            });
        }
        return Ok(Some((end, Entity::Point(value))));
    }
    // Babel tests at most ten positions, including the semicolon. All 253
    // admitted names are ASCII and at most eight units, but unknown input can
    // contain arbitrary Unicode. Count UTF-16 units as its scanner does.
    let mut count = 0;
    for (offset, character) in raw[cursor..].char_indices() {
        if count >= 10 {
            break;
        }
        if character == ';' {
            let end = cursor + offset;
            return Ok(
                entities::lookup(&raw[cursor..end]).map(|value| (end + 1, Entity::Unit(value)))
            );
        }
        count += character.len_utf16();
    }
    Ok(None)
}

fn digit(byte: u8, radix: u32) -> Option<u32> {
    match byte {
        b'0'..=b'9' => Some(u32::from(byte - b'0')),
        b'a'..=b'f' if radix == 16 => Some(u32::from(byte - b'a') + 10),
        b'A'..=b'F' if radix == 16 => Some(u32::from(byte - b'A') + 10),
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
    for (index, line) in Lines::new(input).enumerate() {
        let mut start = 0;
        let mut end = line.len();
        if index != 0 {
            while start < end && matches!(line[start], 9 | 32) {
                start += 1;
            }
        }
        if index != last_line {
            while end > start && matches!(line[end - 1], 9 | 32) {
                end -= 1;
            }
        }
        if start < end {
            output.extend(
                line[start..end]
                    .iter()
                    .map(|&unit| if unit == 9 { 32 } else { unit }),
            );
            if index != last_nonempty {
                output.push(32);
            }
        }
    }
    output
}

struct Lines<'a> {
    input: &'a [u16],
    cursor: Option<usize>,
}

impl<'a> Lines<'a> {
    const fn new(input: &'a [u16]) -> Self {
        Self {
            input,
            cursor: Some(0),
        }
    }
}

impl<'a> Iterator for Lines<'a> {
    type Item = &'a [u16];

    fn next(&mut self) -> Option<Self::Item> {
        let start = self.cursor?;
        for end in start..self.input.len() {
            if matches!(self.input[end], 10 | 13) {
                let skip =
                    usize::from(self.input[end] == 13 && self.input.get(end + 1) == Some(&10));
                self.cursor = Some(end + 1 + skip);
                return Some(&self.input[start..end]);
            }
        }
        self.cursor = None;
        Some(&self.input[start..])
    }
}
