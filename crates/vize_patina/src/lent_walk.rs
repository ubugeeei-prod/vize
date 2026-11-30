//! oxc walks that lend each node for the borrow of the walked root.
//!
//! oxc's `Visit<'a>` passes every node to its callback as `&T<'a>`, borrowed
//! for that callback only, even when the walk started from a root borrowed for
//! `'a`. Component-options rules keep the option calls they find for the
//! whole borrow of the program, so they need the nodes at `'a`.
//!
//! This module restores that lifetime once. Its visitor, `Lending`, is
//! private, and the only way to drive it is an entry point below whose root
//! is borrowed for `'a`. oxc's walk reaches each node from the root through
//! struct fields, `oxc_allocator::Vec<'a, _>` items and `oxc_allocator::Box<'a, _>`
//! targets, so every node it lends lies inside the root's borrow and stays
//! shared and alive for `'a`.

use oxc_ast::ast::{CallExpression, Program};
use oxc_ast_visit::{Visit, walk};

#[cfg(test)]
mod tests;

/// The nodes a walk lends at the root's lifetime `'a`.
///
/// Every hook has a default that keeps oxc's default traversal.
pub(crate) trait LentNodes<'a> {
    /// A call expression, before the walk enters its callee and arguments.
    #[inline]
    fn call_expression(&mut self, _call: &'a CallExpression<'a>) {}
}

/// Walk a whole program.
pub(crate) fn walk_program<'a>(nodes: &mut impl LentNodes<'a>, program: &'a Program<'a>) {
    walk::walk_program(&mut Lending { nodes }, program);
}

/// The visitor behind the entry points. No other code can build one, so a
/// `Lending` only ever walks a root borrowed for `'a`.
struct Lending<'n, N> {
    nodes: &'n mut N,
}

impl<'a, N: LentNodes<'a>> Visit<'a> for Lending<'_, N> {
    #[inline]
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        // SAFETY: `it` belongs to the program borrowed for `'a` at the only
        // entry point. Lending a shared reference preserves its provenance
        // and cannot outlive that program's borrow.
        let call: &'a CallExpression<'a> = unsafe { &*std::ptr::from_ref(it) };
        self.nodes.call_expression(call);
        walk::walk_call_expression(self, it);
    }
}
