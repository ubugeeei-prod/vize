//! String literal values as UTF-8 text.
//!
//! A literal value is WTF-8 and may hold lone surrogates, which have no UTF-8
//! spelling. Comparisons read such a value as `"\u{FFFD}"`, which matches no
//! real name; stored text keeps the escaped spelling earlier releases gave it.

use oxc_ast::ast::StringLiteral;
use vize_l0::String;

/// The literal's text for comparisons and lookups.
pub(crate) fn text<'a>(literal: &StringLiteral<'a>) -> &'a str {
    literal.value.as_str().unwrap_or("\u{FFFD}")
}

/// The literal's text as an owned string, for stored names and output.
pub(crate) fn owned(literal: &StringLiteral<'_>) -> String {
    match literal.value.as_str() {
        Some(text) => String::from(text),
        None => vize_l0::js_string::legacy_lossy(literal.value),
    }
}

/// Run `f` on the literal's output text: the UTF-8 value, or the escaped
/// spelling when the value holds lone surrogates.
pub(crate) fn with_text<R>(literal: &StringLiteral<'_>, f: impl FnOnce(&str) -> R) -> R {
    match literal.value.as_str() {
        Some(text) => f(text),
        None => f(&vize_l0::js_string::legacy_lossy(literal.value)),
    }
}
