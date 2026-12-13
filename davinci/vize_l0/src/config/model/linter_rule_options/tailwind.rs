//! Tailwind CSS settings (`linter.tailwind`) and the Tailwind rule options.
//!
//! The shared settings name the Tailwind v4 CSS entry the design-system rules
//! load and the helper functions whose arguments are class lists. They travel
//! with the rule options so config `entries[]` can scope them per app. An
//! authored object replaces the earlier layer's object as a whole.

use std::fmt;

use serde::de::{MapAccess, Visitor};
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::String;

/// The Tailwind v4 CSS entry: one file, or one file per glob of linted files.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TailwindEntry {
    /// One entry for every linted file.
    Path(String),
    /// `(glob, entry)` pairs in authored order; the first matching glob wins.
    Globs(Vec<(String, String)>),
}

impl Serialize for TailwindEntry {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Path(path) => serializer.serialize_str(path),
            Self::Globs(globs) => {
                let mut map = serializer.serialize_map(Some(globs.len()))?;
                for (glob, entry) in globs {
                    map.serialize_entry(glob, entry)?;
                }
                map.end()
            }
        }
    }
}

impl<'de> Deserialize<'de> for TailwindEntry {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct EntryVisitor;

        impl<'de> Visitor<'de> for EntryVisitor {
            type Value = TailwindEntry;

            fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
                formatter.write_str("a CSS entry path or a map from file globs to CSS entry paths")
            }

            fn visit_str<E: serde::de::Error>(self, value: &str) -> Result<Self::Value, E> {
                Ok(TailwindEntry::Path(value.into()))
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut globs = Vec::new();
                while let Some((glob, entry)) = map.next_entry::<String, String>()? {
                    globs.push((glob, entry));
                }
                Ok(TailwindEntry::Globs(globs))
            }
        }

        deserializer.deserialize_any(EntryVisitor)
    }
}

/// `linter.tailwind`: shared Tailwind CSS settings.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct TailwindSettings {
    /// The Tailwind v4 CSS entry (`@import "tailwindcss"`), relative to the
    /// project. The design-system and line-wrapping rules skip files without one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entry: Option<TailwindEntry>,
    /// Helper functions whose arguments are class lists. `None` keeps the
    /// built-in list (`cn`, `clsx`, `cva`, `cx`, `tv`, `twMerge`, ...).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub callees: Option<Vec<String>>,
}

/// A pattern matched against an entire authored class token, including variants.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TailwindRestriction {
    /// Rust regular expression.
    pub pattern: String,
    /// Optional guidance for a matching class.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

/// Options for the opt-in restricted class rule.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TailwindRestrictedClassesOptions {
    /// First matching pattern wins.
    pub restrict: Vec<TailwindRestriction>,
}

/// `ecosystem/tailwind-no-unknown-classes`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct TailwindUnknownClassesOptions {
    /// Regular expressions for class names that are known elsewhere.
    pub ignore: Vec<String>,
}

/// `ecosystem/tailwind-enforce-consistent-line-wrapping`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct TailwindLineWrappingOptions {
    /// The longest line a class list may make. Defaults to the formatter's
    /// `printWidth`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub print_width: Option<u32>,
    /// At most this many classes per wrapped line; `0` or absent fills lines
    /// up to the print width.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub classes_per_line: Option<u32>,
}

/// Flattened Tailwind settings and rule options.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct TailwindRuleOptions {
    /// `linter.tailwind`, carried with the rule options.
    #[serde(rename = "tailwind", skip_serializing_if = "Option::is_none")]
    pub settings: Option<TailwindSettings>,
    /// `ecosystem/tailwind-no-restricted-classes`.
    #[serde(
        rename = "ecosystem/tailwind-no-restricted-classes",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_restricted_classes: Option<TailwindRestrictedClassesOptions>,
    /// `ecosystem/tailwind-no-unknown-classes`.
    #[serde(
        rename = "ecosystem/tailwind-no-unknown-classes",
        skip_serializing_if = "Option::is_none"
    )]
    pub no_unknown_classes: Option<TailwindUnknownClassesOptions>,
    /// `ecosystem/tailwind-enforce-consistent-line-wrapping`.
    #[serde(
        rename = "ecosystem/tailwind-enforce-consistent-line-wrapping",
        skip_serializing_if = "Option::is_none"
    )]
    pub line_wrapping: Option<TailwindLineWrappingOptions>,
    /// The formatter's effective `printWidth`, the line-wrapping rule's
    /// default width. Hosts fill it from the config; it is never authored.
    #[serde(skip)]
    pub formatter_print_width: Option<u32>,
}

impl TailwindRuleOptions {
    /// Whether nothing Tailwind-related is configured. The formatter's width
    /// alone configures nothing.
    pub fn is_empty(&self) -> bool {
        self.settings.is_none()
            && self.no_restricted_classes.is_none()
            && self.no_unknown_classes.is_none()
            && self.line_wrapping.is_none()
    }

    /// Apply a later config layer. Each authored object replaces the earlier one.
    pub fn merge_from(&mut self, overlay: &Self) {
        if overlay.settings.is_some() {
            self.settings = overlay.settings.clone();
        }
        if overlay.no_restricted_classes.is_some() {
            self.no_restricted_classes = overlay.no_restricted_classes.clone();
        }
        if overlay.no_unknown_classes.is_some() {
            self.no_unknown_classes = overlay.no_unknown_classes.clone();
        }
        if overlay.line_wrapping.is_some() {
            self.line_wrapping = overlay.line_wrapping;
        }
        if overlay.formatter_print_width.is_some() {
            self.formatter_print_width = overlay.formatter_print_width;
        }
    }
}

impl super::ConfigLintRuleOptions {
    /// Tailwind CSS settings and rule options.
    #[inline]
    pub fn tailwind(&self) -> &TailwindRuleOptions {
        &self.tailwind
    }

    /// Carry the formatter's effective `printWidth`, the default width of
    /// `ecosystem/tailwind-enforce-consistent-line-wrapping`.
    pub fn set_formatter_print_width(&mut self, print_width: u32) {
        self.tailwind.formatter_print_width = Some(print_width);
    }

    /// Carry `linter.tailwind` with these options; it replaces any earlier value.
    pub fn set_tailwind_settings(&mut self, settings: TailwindSettings) {
        self.tailwind.settings = Some(settings);
    }
}

#[cfg(test)]
mod tests;
