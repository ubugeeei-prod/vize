//! What the tests of the crates above this one ask of generated TypeScript.

use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::{String, cstr};

/// The syntax errors of a `.tsx` document, or `None` when it parses.
pub fn tsx_syntax_errors(text: &str) -> Option<String> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, text, SourceType::tsx()).parse();
    (parsed.panicked || !parsed.diagnostics.is_empty()).then(|| cstr!("{:?}", parsed.diagnostics))
}
