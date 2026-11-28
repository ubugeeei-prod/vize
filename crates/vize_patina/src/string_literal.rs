//! String literal values as UTF-8 text.
//!
//! A literal value is WTF-8 and may hold lone surrogates, which have no UTF-8
//! spelling. Comparisons read such a value as `"\u{FFFD}"`, which matches no
//! real name; stored text keeps the escaped spelling earlier releases gave it.

use oxc_ast::{StaticPropertyName, ast::StringLiteral};
use vize_l0::String;

/// The literal's text for comparisons and lookups.
pub(crate) fn text<'a>(literal: &StringLiteral<'a>) -> &'a str {
    js_text(literal.value)
}

/// The literal's text as an owned string, for stored names and output.
pub(crate) fn owned(literal: &StringLiteral<'_>) -> String {
    js_owned(literal.value)
}

/// A JavaScript string value's text for comparisons and lookups.
pub(crate) fn js_text<'a>(value: impl Into<StaticPropertyName<'a>>) -> &'a str {
    match value.into() {
        StaticPropertyName::Borrowed(value) => value.as_str().unwrap_or("\u{FFFD}"),
        StaticPropertyName::Owned(_) => "\u{FFFD}",
    }
}

/// A JavaScript string value as an owned string, for stored names and output.
pub(crate) fn js_owned<'a>(value: impl Into<StaticPropertyName<'a>>) -> String {
    match value.into() {
        StaticPropertyName::Borrowed(value) => match value.as_str() {
            Some(text) => String::from(text),
            None => vize_l0::js_string::legacy_lossy(value),
        },
        StaticPropertyName::Owned(value) => String::from(value.as_str()),
    }
}

/// A static property name's text for comparisons and lookups.
pub(crate) fn name_text<'n>(name: &'n StaticPropertyName<'_>) -> &'n str {
    name.as_str().unwrap_or("\u{FFFD}")
}

/// Run `f` on the literal's output text: the UTF-8 value, or the escaped
/// spelling when the value holds lone surrogates.
pub(crate) fn with_text<R>(literal: &StringLiteral<'_>, f: impl FnOnce(&str) -> R) -> R {
    match literal.value.as_str() {
        Some(text) => f(text),
        None => f(&vize_l0::js_string::legacy_lossy(literal.value)),
    }
}
