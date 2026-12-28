//! Classify incomplete editor values without mistaking comment punctuation for code.

use super::looks_incomplete;
use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::cstr;

/// Classifier for computed entries whose emitted delimiters are comment-safe.
pub(crate) fn computed_expression_needs_repair(source: &str) -> bool {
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
        && !expression_parses_with_newline(trimmed)
}

fn expression_parses_with_newline(expr: &str) -> bool {
    let allocator = Allocator::default();
    let wrapped = cstr!("void ({expr}\n);\n");
    let parsed = Parser::new(&allocator, wrapped.as_str(), SourceType::ts()).parse();
    !parsed.panicked && parsed.diagnostics.is_empty()
}
