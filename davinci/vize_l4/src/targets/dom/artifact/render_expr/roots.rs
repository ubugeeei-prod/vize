//! The retained AST owns the distinction between an element and a fragment.
use alloc::vec::Vec;
use oxc_ast::ast::{Expression, JSXElement, JSXFragment};
use oxc_ast_visit::Visit;

pub(super) fn fragments(expression: &Expression<'_>) -> Vec<bool> {
    let mut roots = Roots(Vec::new());
    vize_l0::ensure_sufficient_stack(|| roots.visit_expression(expression));
    roots.0
}

struct Roots(Vec<bool>);
impl<'a> Visit<'a> for Roots {
    fn visit_jsx_element(&mut self, _: &JSXElement<'a>) {
        self.0.push(false);
    }
    fn visit_jsx_fragment(&mut self, _: &JSXFragment<'a>) {
        self.0.push(true);
    }
}
