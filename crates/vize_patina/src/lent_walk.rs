//! Immutable OXC traversal that borrows every node for the walked root.
//!
//! The generated visitor retains the pinned upstream traversal and default
//! dispatch, with each node argument borrowed for `'a`. Rust's borrow checker
//! follows fields, arena vectors and arena boxes from that root. Hooks can
//! retain nodes for the root's lifetime without widening any borrow.

use oxc_ast::ast::{
    CallExpression, Expression, JSXElement, JSXExpressionContainer, JSXFragment, Program,
};
mod generated;

use generated::{Visit, walk};

#[cfg(test)]
mod tests;

/// The nodes a walk lends at the root's lifetime `'a`.
///
/// Every hook has a default that keeps oxc's default traversal.
pub(crate) trait LentNodes<'a> {
    /// A JSX element. Return whether to walk into it.
    #[inline]
    fn enter_jsx_element(&mut self, _element: &'a JSXElement<'a>) -> bool {
        true
    }

    /// Called after walking into an element whose enter hook returned true.
    #[inline]
    fn leave_jsx_element(&mut self, _element: &'a JSXElement<'a>) {}

    /// A JSX fragment. Return whether to walk into it.
    #[inline]
    fn enter_jsx_fragment(&mut self, _fragment: &'a JSXFragment<'a>) -> bool {
        true
    }

    /// Called after walking into a fragment whose enter hook returned true.
    #[inline]
    fn leave_jsx_fragment(&mut self, _fragment: &'a JSXFragment<'a>) {}

    /// A call expression, before the walk enters its callee and arguments.
    #[inline]
    fn call_expression(&mut self, _call: &'a CallExpression<'a>) {}
}

/// Walk a whole program.
pub(crate) fn walk_program<'a>(nodes: &mut impl LentNodes<'a>, program: &'a Program<'a>) {
    walk::walk_program(&mut Lending { nodes }, program);
}

/// Walk one expression.
pub(crate) fn walk_expression<'a>(nodes: &mut impl LentNodes<'a>, expression: &'a Expression<'a>) {
    walk::walk_expression(&mut Lending { nodes }, expression);
}

/// Walk one JSX expression container.
pub(crate) fn walk_jsx_expression_container<'a>(
    nodes: &mut impl LentNodes<'a>,
    container: &'a JSXExpressionContainer<'a>,
) {
    walk::walk_jsx_expression_container(&mut Lending { nodes }, container);
}

/// The visitor behind the entry points. No other code can build one, so a
/// `Lending` only ever walks a root borrowed for `'a`.
struct Lending<'n, N> {
    nodes: &'n mut N,
}

impl<'a, N: LentNodes<'a>> Visit<'a> for Lending<'_, N> {
    #[inline]
    fn visit_jsx_element(&mut self, it: &'a JSXElement<'a>) {
        let element: &'a JSXElement<'a> = it;
        if self.nodes.enter_jsx_element(element) {
            walk::walk_jsx_element(self, it);
            self.nodes.leave_jsx_element(element);
        }
    }

    #[inline]
    fn visit_jsx_fragment(&mut self, it: &'a JSXFragment<'a>) {
        let fragment: &'a JSXFragment<'a> = it;
        if self.nodes.enter_jsx_fragment(fragment) {
            walk::walk_jsx_fragment(self, it);
            self.nodes.leave_jsx_fragment(fragment);
        }
    }

    #[inline]
    fn visit_call_expression(&mut self, it: &'a CallExpression<'a>) {
        let call: &'a CallExpression<'a> = it;
        self.nodes.call_expression(call);
        walk::walk_call_expression(self, it);
    }
}
