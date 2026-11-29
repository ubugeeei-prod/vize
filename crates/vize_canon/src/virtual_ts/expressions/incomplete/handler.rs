//! A listener body can contain statements that are not one expression.

use super::{IsolatedExpression, isolate_incomplete_expression};
use oxc_allocator::Allocator;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::cstr;

pub(crate) fn isolate_incomplete_handler(source: &str) -> IsolatedExpression<'_> {
    let isolated = isolate_incomplete_expression(source);
    if isolated.is_owned() {
        let allocator = Allocator::default();
        let wrapped = cstr!("void (() => {{\n{source}\n}});\n");
        let mut parsed = Parser::new(&allocator, &wrapped, SourceType::ts()).parse();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            parsed = Parser::new(&allocator, &wrapped, SourceType::tsx()).parse();
        }
        if !parsed.panicked && parsed.diagnostics.is_empty() {
            return IsolatedExpression::Borrowed(source);
        }
    }
    isolated
}
