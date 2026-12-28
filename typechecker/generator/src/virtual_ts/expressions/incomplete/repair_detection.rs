//! Classify incomplete editor values without mistaking comment punctuation for code.

use super::{expression_parses, looks_incomplete};

/// True only for the editor expression shapes the standalone emitter repairs.
pub(crate) fn needs_expression_repair(source: &str) -> bool {
    let trimmed = source.trim();
    if trimmed.is_empty() {
        return false;
    }
    // Comments may hide the executable tail. Check the original expression
    // with a line break before synthetic delimiters, then inspect a stripped
    // tail only when the actual source does not parse.
    let candidate = if trimmed.contains("//") || trimmed.ends_with("*/") {
        vize_semantic::drawer::strip_js_comments(trimmed)
    } else {
        std::borrow::Cow::Borrowed(trimmed)
    };
    (looks_incomplete(trimmed) || candidate.trim().is_empty() || looks_incomplete(candidate.trim()))
        && !expression_parses(trimmed)
}
