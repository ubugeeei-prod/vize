//! Text of OXC string values and property keys, spelled as OXC 0.142 spelled them.
//!
//! A value with a lone surrogate has no UTF-8 form; 0.142 wrote each lone
//! surrogate as U+FFFD followed by its four hex digits. Every other value is
//! borrowed as is.

#[cfg(feature = "native")]
use oxc_ast::ast::PropertyKey;
use oxc_ast::ast::{ModuleExportName, StringLiteral};
use vize_l0::String;
#[cfg(feature = "native")]
use vize_l0::cstr;
use vize_l0::legacy_lossy;

/// A string literal's text, borrowed unless it holds a lone surrogate; then
/// the legacy spelling is written to `legacy` and borrowed from there.
pub(crate) fn literal_text<'s>(literal: &'s StringLiteral<'_>, legacy: &'s mut String) -> &'s str {
    match literal.value.as_str() {
        Some(text) => text,
        None => {
            *legacy = legacy_lossy(literal.value);
            legacy.as_str()
        }
    }
}

/// A string literal's text as an owned string.
pub(crate) fn literal_string(literal: &StringLiteral<'_>) -> String {
    match literal.value.as_str() {
        Some(text) => String::from(text),
        None => legacy_lossy(literal.value),
    }
}

/// A module export name's text. Unlike [`ModuleExportName::name`], a string
/// name with a lone surrogate does not panic.
pub(crate) fn export_name_text<'s>(
    name: &'s ModuleExportName<'_>,
    legacy: &'s mut String,
) -> &'s str {
    match name {
        ModuleExportName::IdentifierName(identifier) => identifier.name.as_str(),
        ModuleExportName::IdentifierReference(identifier) => identifier.name.as_str(),
        ModuleExportName::StringLiteral(literal) => literal_text(literal, legacy),
    }
}

/// The name 0.142 `PropertyKey::static_name` gave a key, computed or not:
/// numbers keep Rust's `f64` display and lone surrogates the legacy spelling.
#[cfg(feature = "native")]
pub(crate) fn legacy_static_name(key: &PropertyKey<'_>) -> Option<String> {
    Some(match key {
        PropertyKey::StaticIdentifier(identifier) => String::from(identifier.name.as_str()),
        PropertyKey::StringLiteral(literal) | PropertyKey::StaticStringLiteral(literal) => {
            literal_string(literal)
        }
        PropertyKey::RegExpLiteral(literal) => cstr!("{}", literal.regex),
        PropertyKey::NumericLiteral(literal) | PropertyKey::StaticNumericLiteral(literal) => {
            cstr!("{}", literal.value)
        }
        PropertyKey::BigIntLiteral(literal) | PropertyKey::StaticBigIntLiteral(literal) => {
            String::from(literal.value.as_str())
        }
        PropertyKey::NullLiteral(_) => String::from("null"),
        PropertyKey::TemplateLiteral(literal) => {
            let value = literal.single_quasi()?;
            match value.as_str() {
                Some(text) => String::from(text),
                None => legacy_lossy(value),
            }
        }
        _ => return None,
    })
}
