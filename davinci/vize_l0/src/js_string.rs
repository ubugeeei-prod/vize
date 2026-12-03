//! JavaScript string literals shared by compiler-owned producers.

use crate::String;

/// Borrowed semantic JavaScript text, independent of its source grammar.
///
/// Most strings are ordinary UTF-8. JavaScript also permits unpaired UTF-16
/// code units, which must survive without replacement characters or an
/// implementation-specific sentinel encoding.
#[derive(Clone, Copy, Debug)]
pub enum JsStringValue<'a> {
    Utf8(&'a str),
    Utf16(&'a [u16]),
}

impl<'a> JsStringValue<'a> {
    #[must_use]
    pub const fn as_utf8(self) -> Option<&'a str> {
        match self {
            Self::Utf8(text) => Some(text),
            Self::Utf16(_) => None,
        }
    }

    /// Exact JavaScript string code units; no allocation or lossy decoding.
    #[must_use]
    pub fn code_units(self) -> JsStringCodeUnits<'a> {
        JsStringCodeUnits(match self {
            Self::Utf8(text) => CodeUnits::Utf8(text.encode_utf16()),
            Self::Utf16(units) => CodeUnits::Utf16(units.iter().copied()),
        })
    }
}

impl PartialEq for JsStringValue<'_> {
    fn eq(&self, other: &Self) -> bool {
        match (*self, *other) {
            (Self::Utf8(left), Self::Utf8(right)) => left == right,
            (Self::Utf16(left), Self::Utf16(right)) => left == right,
            _ => self.code_units().eq(other.code_units()),
        }
    }
}

impl Eq for JsStringValue<'_> {}

#[derive(Clone)]
enum CodeUnits<'a> {
    Utf8(core::str::EncodeUtf16<'a>),
    Utf16(core::iter::Copied<core::slice::Iter<'a, u16>>),
}

/// The borrowed code-unit iterator returned by [`JsStringValue::code_units`].
#[derive(Clone)]
pub struct JsStringCodeUnits<'a>(CodeUnits<'a>);

impl Iterator for JsStringCodeUnits<'_> {
    type Item = u16;

    fn next(&mut self) -> Option<Self::Item> {
        match &mut self.0 {
            CodeUnits::Utf8(units) => units.next(),
            CodeUnits::Utf16(units) => units.next(),
        }
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        match &self.0 {
            CodeUnits::Utf8(units) => units.size_hint(),
            CodeUnits::Utf16(units) => units.size_hint(),
        }
    }
}

impl core::iter::FusedIterator for JsStringCodeUnits<'_> {}

/// Append one semantic JavaScript string as a double-quoted literal.
/// UTF-8 text keeps the existing emitter's exact bytes.
pub fn push_js_string_value_literal(output: &mut String, value: JsStringValue<'_>) {
    let units = match value {
        JsStringValue::Utf8(text) => {
            push_js_string_literal(output, text);
            return;
        }
        JsStringValue::Utf16(units) => units,
    };
    output.push('"');
    for decoded in core::char::decode_utf16(units.iter().copied()) {
        match decoded {
            Ok('"') => output.push_str("\\\""),
            Ok('\\') => output.push_str("\\\\"),
            Ok('\n') => output.push_str("\\n"),
            Ok('\r') => output.push_str("\\r"),
            Ok('\t') => output.push_str("\\t"),
            Ok('\u{08}') => output.push_str("\\b"),
            Ok('\u{0c}') => output.push_str("\\f"),
            Ok(character @ '\u{00}'..='\u{1f}') => {
                push_control_escape(output, character as u8);
            }
            Ok(character) => output.push(character),
            Err(error) => push_code_unit_escape(output, error.unpaired_surrogate()),
        }
    }
    output.push('"');
}

/// Append one double-quoted JavaScript string literal.
pub fn push_js_string_literal(output: &mut String, value: &str) {
    output.push('"');

    let mut segment_start = 0usize;
    for (index, char) in value.char_indices() {
        let escaped = match char {
            '"' => Some("\\\""),
            '\\' => Some("\\\\"),
            '\n' => Some("\\n"),
            '\r' => Some("\\r"),
            '\t' => Some("\\t"),
            '\u{08}' => Some("\\b"),
            '\u{0c}' => Some("\\f"),
            '\u{00}'..='\u{1f}' => {
                output.push_str(value.get(segment_start..index).unwrap_or_default());
                push_control_escape(output, char as u8);
                segment_start = index + char.len_utf8();
                None
            }
            _ => None,
        };

        if let Some(escaped) = escaped {
            output.push_str(value.get(segment_start..index).unwrap_or_default());
            output.push_str(escaped);
            segment_start = index + char.len_utf8();
        }
    }

    output.push_str(value.get(segment_start..).unwrap_or_default());
    output.push('"');
}

fn push_control_escape(output: &mut String, byte: u8) {
    output.push_str("\\u00");
    for nibble in [byte >> 4, byte & 0x0f] {
        output.push(char::from_digit(u32::from(nibble), 16).unwrap_or('0'));
    }
}

fn push_code_unit_escape(output: &mut String, unit: u16) {
    output.push_str("\\u");
    for byte in unit.to_be_bytes() {
        for nibble in [byte >> 4, byte & 0x0f] {
            let ascii = if nibble < 10 {
                b'0' + nibble
            } else {
                b'a' + nibble - 10
            };
            output.push(char::from(ascii));
        }
    }
}

#[cfg(test)]
mod tests;
