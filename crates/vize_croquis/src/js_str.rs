//! UTF-8 spellings of OXC string values, shared by the legacy compiler crates.
//!
//! OXC stores string values as WTF-8, so a value holding a lone surrogate has
//! no `&str` view. Emitted code and stored names keep the spelling such values
//! always had here: each lone surrogate as `\u{FFFD}` and its code unit in four
//! lowercase hex digits. A value only compared with known names reads as
//! [`UNMATCHED`]. `ModuleExportName::name` panics on a lone surrogate, which a
//! recovered parse can still hold, so export names go through these helpers.

use oxc_ast::{
    StaticPropertyName,
    ast::{ExportSpecifier, ModuleExportName, PropertyKey, StringLiteral, TemplateElement},
};
use vize_carton::{CompactString, ToCompactString, js_string::legacy_lossy};

/// A value that only meets known names; a lone surrogate matches none of them.
pub const UNMATCHED: &str = "\u{FFFD}";

/// A string value: borrowed, or the owned spelling of one with a lone surrogate.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum JsText<'a> {
    Borrowed(&'a str),
    Legacy(CompactString),
}

impl<'a> JsText<'a> {
    /// The value of a string literal.
    pub fn of(literal: &StringLiteral<'a>) -> Self {
        Self::from_js(literal.value)
    }

    /// A WTF-8 string value (a `JSStr`) or a static property name.
    pub fn from_js(value: impl Into<StaticPropertyName<'a>>) -> Self {
        match value.into() {
            StaticPropertyName::Borrowed(value) => match value.as_str() {
                Some(text) => Self::Borrowed(text),
                None => Self::Legacy(legacy_lossy(value)),
            },
            StaticPropertyName::Owned(value) => Self::Legacy(CompactString::new(value.as_str())),
        }
    }

    pub fn as_str(&self) -> &str {
        match self {
            Self::Borrowed(value) => value,
            Self::Legacy(value) => value.as_str(),
        }
    }

    pub fn into_compact(self) -> CompactString {
        match self {
            Self::Borrowed(value) => CompactString::new(value),
            Self::Legacy(value) => value,
        }
    }
}

impl AsRef<str> for JsText<'_> {
    fn as_ref(&self) -> &str {
        self.as_str()
    }
}

impl core::ops::Deref for JsText<'_> {
    type Target = str;

    fn deref(&self) -> &str {
        self.as_str()
    }
}

/// A string literal's value, borrowed unless it holds a lone surrogate.
pub fn string_literal_str<'s, 'a: 's>(
    literal: &StringLiteral<'a>,
    legacy: &'s mut CompactString,
) -> &'s str {
    match literal.value.as_str() {
        Some(value) => value,
        None => {
            *legacy = legacy_lossy(literal.value);
            legacy.as_str()
        }
    }
}

/// The owned spelling of a string literal's value.
pub fn string_literal_value(literal: &StringLiteral<'_>) -> CompactString {
    value(literal.value)
}

/// The owned spelling of a string value (a `JSStr`) or a static property name.
pub fn value<'a>(value: impl Into<StaticPropertyName<'a>>) -> CompactString {
    JsText::from_js(value).into_compact()
}

/// A template element's cooked text, or its raw text when it has no cooked value.
pub fn quasi_text<'a>(quasi: &TemplateElement<'a>) -> JsText<'a> {
    quasi.value.cooked.map_or_else(
        || JsText::Borrowed(quasi.value.raw.as_str()),
        JsText::from_js,
    )
}

/// A module export name, borrowed unless it holds a lone surrogate.
pub fn export_name<'a>(name: &ModuleExportName<'a>) -> JsText<'a> {
    match name {
        ModuleExportName::StringLiteral(literal) => JsText::of(literal),
        name => JsText::Borrowed(name.name().as_str()),
    }
}

/// The owned spelling of a module export name.
pub fn export_name_value(name: &ModuleExportName<'_>) -> CompactString {
    export_name(name).into_compact()
}

/// A module export name compared only with known names.
pub fn export_name_str<'a>(name: &ModuleExportName<'a>) -> &'a str {
    match name {
        ModuleExportName::StringLiteral(literal) => literal.value.as_str().unwrap_or(UNMATCHED),
        name => name.name().as_str(),
    }
}

/// The `(exported, local)` names of an export specifier.
pub fn export_specifier_names(specifier: &ExportSpecifier<'_>) -> (CompactString, CompactString) {
    (
        export_name_value(&specifier.exported),
        export_name_value(&specifier.local),
    )
}

/// A property key's static name, spelled as it always was here: numeric keys
/// use Rust's `f64` display (`1e21` is `1000000000000000000000`).
pub fn key_static_name(key: &PropertyKey<'_>) -> Option<CompactString> {
    match key {
        PropertyKey::NumericLiteral(literal) | PropertyKey::StaticNumericLiteral(literal) => {
            Some(literal.value.to_compact_string())
        }
        key => key.static_name().map(value),
    }
}
