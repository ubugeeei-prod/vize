//! Project-specific class restrictions, independent of Tailwind's design system.
use crate::String;
use serde::{Deserialize, Serialize};

/// An exact class name or a regular expression with an optional explanation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum TailwindClassRestriction {
    /// Match this complete class name exactly.
    Name(String),
    /// Match a class name against this regular expression.
    Pattern(TailwindClassPattern),
}

/// A pattern and the project's explanation for the restriction.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TailwindClassPattern {
    /// A Rust regular expression applied to the complete class token.
    pub pattern: String,
    /// An optional explanation shown with the diagnostic.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

/// Options for `ecosystem/tailwind-no-restricted-classes`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct TailwindRestrictedClassesOptions {
    /// Restrictions in priority order; the first match reports each class once.
    pub restrict: Vec<TailwindClassRestriction>,
}

impl super::ConfigLintRuleOptions {
    /// Explicit class restrictions; options alone do not enable the rule.
    pub fn tailwind_restricted_classes(&self) -> Option<&TailwindRestrictedClassesOptions> {
        self.tailwind_restrictions.as_ref()
    }
}

#[cfg(test)]
mod tests;
