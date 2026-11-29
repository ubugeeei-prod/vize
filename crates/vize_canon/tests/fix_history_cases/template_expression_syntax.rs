//! Cases of the `content-mapper-template-expression-syntax` pack.

/// Each case checks one SFC, so its diagnostics keep one order on every
/// platform.
pub(crate) const CASES: &[&str] = &[
    "authored-errors",
    "syntax-error-keeps-sfc-module",
    "template-value-operators",
    "template-value-listeners",
    "template-value-delimiters",
];
