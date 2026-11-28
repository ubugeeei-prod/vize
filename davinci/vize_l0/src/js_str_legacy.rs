//! The spelling OXC 0.142 gave string values with lone surrogates.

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
