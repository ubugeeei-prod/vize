//! JavaScript string literals shared by compiler-owned producers.

use oxc_str::JSStr;

use crate::String;

/// The UTF-8 spelling OXC 0.142 gave a string value that holds lone surrogates.
///
/// Each lone surrogate is `\u{FFFD}` followed by its code unit in four lowercase hex
/// digits, and an authored `\u{FFFD}` is `\u{FFFD}fffd`. Callers take this branch only
/// when [`JSStr::as_str`] is `None`; other values are already UTF-8.
pub fn legacy_lossy(value: JSStr<'_>) -> String {
    let mut output = String::with_capacity(value.len());
    for unit in value.chars() {
        match unit.to_char() {
            Some('\u{FFFD}') => output.push_str("\u{FFFD}fffd"),
            Some(char) => output.push(char),
            None => {
                output.push('\u{FFFD}');
                let code = unit.to_u32();
                for shift in [12, 8, 4, 0] {
                    let nibble = (code >> shift) & 0x0f;
                    output.push(char::from_digit(nibble, 16).unwrap_or('0'));
                }
            }
        }
    }
    output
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

#[cfg(test)]
mod tests;
