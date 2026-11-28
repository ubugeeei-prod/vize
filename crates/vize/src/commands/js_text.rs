//! Text of OXC string values, spelled as OXC 0.142 spelled them.
//!
//! A value with a lone surrogate has no UTF-8 form; 0.142 wrote each lone
//! surrogate as U+FFFD followed by its four hex digits. Every other value is
//! borrowed as is.

use oxc_allocator::Allocator;
use oxc_ast::ast::{ModuleExportName, StringLiteral};
use vize_l0::String;
use vize_l0::js_string::legacy_lossy;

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

/// A string literal's text for the arena's lifetime; only a lone-surrogate
/// value copies its legacy spelling into `allocator`.
pub(crate) fn literal_text_in<'a>(
    literal: &StringLiteral<'a>,
    allocator: &'a Allocator,
) -> &'a str {
    match literal.value.as_str() {
        Some(text) => text,
        None => allocator.alloc_str(&legacy_lossy(literal.value)),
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
