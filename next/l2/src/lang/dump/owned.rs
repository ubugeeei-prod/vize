// Language-owned implementation included by `dump::owned::expr` so the
// existing public type identity remains stable.

use vize_shared_lib::{Span, String};

use crate::expr::{ExprRef, OpaqueReason};

/// Mirror of [`ExprRef`]: one expression payload as the folio carries it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Expr {
    /// `js(...)` - re-parses into the arena on load.
    Js {
        /// The exact text the retained AST was parsed from.
        source: String,
        /// The authored range of `source`.
        span: Span,
    },
    /// `foreign(...)` - dialect id + source + span (the phase-6 dialect
    /// contract owns the side tables' folio spelling; until then they do
    /// not serialize - see [`crate::expr::ForeignExpr::facts`]).
    Foreign {
        /// The dialect id.
        dialect: String,
        /// The exact authored text.
        source: String,
        /// The authored range of `source`.
        span: Span,
    },
    /// `opaque(...)` - reason + slice + span; pessimal semantics travel
    /// with the reason.
    Opaque {
        /// Why no AST exists.
        reason: OpaqueReason,
        /// The exact authored (or rebuilt) text.
        source: String,
        /// The authored range of `source`.
        span: Span,
    },
    /// `vue.filter(...)` - Vue 2 pipe-filter chain as authored text.
    Filter {
        /// The exact authored text, pipes included.
        source: String,
        /// The authored range of `source`.
        span: Span,
    },
}

/// Mirror of [`crate::op::ForBinding`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForBinding {
    /// The iterated collection, object, or range.
    pub source: Expr,
    /// The per-iteration value binding.
    pub value: Expr,
    /// The second binding position (object key), when authored.
    pub key: Option<Expr>,
    /// The third binding position (index), when authored.
    pub index: Option<Expr>,
}

/// Mirror of [`crate::op::BindingContract`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Contract {
    /// What the view reads.
    pub read: Expr,
    /// What updates write into.
    pub write: Expr,
}

/// Bridge one live expression reference into the owned model.
///
/// Exhaustive with no `_` arm on purpose (the staleness discipline of
/// [`super`]): a new `ExprRef` variant must break this file loudly.
pub(in crate::dump) fn own_expr(expr: &ExprRef<'_>) -> Expr {
    match expr {
        ExprRef::Js(js) => Expr::Js {
            source: String::from(js.source),
            span: js.span,
        },
        ExprRef::Foreign(foreign) => Expr::Foreign {
            dialect: String::from(foreign.dialect),
            source: String::from(foreign.source),
            span: foreign.span,
        },
        ExprRef::Opaque(opaque) => Expr::Opaque {
            reason: opaque.reason,
            source: String::from(opaque.source),
            span: opaque.span,
        },
        ExprRef::Filter(filter) => Expr::Filter {
            source: String::from(filter.source),
            span: filter.span,
        },
    }
}
