//! The retained AST owns the distinction between an element and a fragment.
use alloc::vec::Vec;
use oxc_ast::ast::{Expression, JSXElement, JSXFragment, Statement};
use oxc_ast_visit::{Visit, walk};
use vize_l0::ensure_sufficient_stack;

/// Whether each maximal retained render root produces a fragment, in source order.
pub fn fragments(expression: &Expression<'_>) -> Vec<bool> {
    let mut roots = Roots(Vec::new());
    ensure_sufficient_stack(|| roots.visit_expression(expression));
    roots.0
}

struct Roots(Vec<bool>);
impl<'a> Visit<'a> for Roots {
    fn visit_expression(&mut self, expression: &Expression<'a>) {
        ensure_sufficient_stack(|| walk::walk_expression(self, expression));
    }
    fn visit_statement(&mut self, statement: &Statement<'a>) {
        ensure_sufficient_stack(|| walk::walk_statement(self, statement));
    }
    fn visit_jsx_element(&mut self, _: &JSXElement<'a>) {
        self.0.push(false);
    }
    fn visit_jsx_fragment(&mut self, _: &JSXFragment<'a>) {
        self.0.push(true);
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn ordinary_nested_statements_keep_maximal_root_order() {
        let allocator = vize_l0::Allocator::default();
        let opening = "if (item) {".repeat(16);
        let closing = "}".repeat(16);
        let source =
            vize_l0::cstr!("item => {{ {opening} return <><i/></>; {closing} return <b/>; }}");
        let expression =
            oxc_parser::Parser::new(allocator.as_oxc(), &source, oxc_span::SourceType::tsx())
                .parse_expression()
                .unwrap();
        assert_eq!(super::fragments(&expression), [true, false]);
    }
}
