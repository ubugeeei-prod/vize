//! A listener body can contain statements that are not one expression.

use super::{IsolatedExpression, isolate_incomplete_expression};
use oxc_allocator::Allocator;
use oxc_ast::ast::{Expression, Statement};
use oxc_parser::Parser;
use oxc_span::{GetSpan, SourceType};
use vize_carton::cstr;

pub(crate) fn isolate_incomplete_handler(source: &str) -> IsolatedExpression<'_> {
    let isolated = isolate_incomplete_expression(source);
    if isolated.is_owned() {
        let allocator = Allocator::default();
        const PREFIX: &str = "void (() => {\n";
        let wrapped = cstr!("{PREFIX}{source}\n}});\n");
        let mut parsed = Parser::new(&allocator, &wrapped, SourceType::ts()).parse();
        if parsed.fatal_error || !parsed.diagnostics.is_empty() {
            parsed = Parser::new(&allocator, &wrapped, SourceType::tsx()).parse();
        }
        if !parsed.fatal_error
            && parsed.diagnostics.is_empty()
            && let [Statement::ExpressionStatement(statement)] = parsed.program.body.as_slice()
            && let Expression::UnaryExpression(unary) = statement.expression.without_parentheses()
            && let Expression::ArrowFunctionExpression(arrow) = unary.argument.without_parentheses()
            && arrow.span.start as usize == "void (".len()
            && arrow.body.span().start as usize == PREFIX.len() - 2
            && arrow.body.span().end as usize == PREFIX.len() + source.len() + 2
        {
            return IsolatedExpression::Borrowed(source);
        }
    }
    isolated
}

#[cfg(test)]
mod tests {
    #[test]
    fn statement_recovery_never_accepts_a_handler_that_escapes_its_wrapper() {
        for source in ["first(); count++", "first(); count--"] {
            assert!(
                !super::isolate_incomplete_handler(source).is_owned(),
                "{source}"
            );
        }
        for source in ["count +", "}); void 0; void (() => {", "}), (() => {"] {
            assert!(
                super::isolate_incomplete_handler(source).is_owned(),
                "{source}"
            );
        }
        let fallback = super::isolate_incomplete_handler(" (missing +");
        assert!(fallback.is_owned());
        assert_eq!(fallback.as_str(), "undefined");
        assert_eq!(fallback.mapped_str(), "undefined");
    }
}
