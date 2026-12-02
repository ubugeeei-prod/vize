//! Owned lazy host expressions and their dedicated folio load entry.

use super::{Expr, Op};
use alloc::vec::Vec;
use vize_l0::Span;

/// Mirror of [`crate::op::RenderExprOp`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderExpr {
    /// Exact host-language source and its authored span.
    pub expression: Expr,
    /// Maximal render roots in authored order.
    pub regions: Vec<RenderExprRegion>,
    /// Complete authored owner.
    pub span: Span,
}

/// Mirror of [`crate::op::RenderExprRegion`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderExprRegion {
    /// Exact authored replacement range.
    pub span: Span,
    /// Its lazily executed region.
    pub ops: Vec<Op>,
}

impl RenderExpr {
    /// Restore the host AST from a folio into an independent compile arena.
    /// This dedicated entry never admits TSX in ordinary `js(...)` positions.
    pub fn load_expression_in<'a>(
        &self,
        allocator: &'a vize_l0::Allocator,
    ) -> Result<&'a crate::expr::JsExpr<'a>, crate::op::RenderExprError> {
        use crate::{
            expr::{ExprRef, JsExpr},
            op::{RenderExprError, render_expr::validate_render_regions},
        };
        let Expr::Js { source, span } = &self.expression else {
            return Err(RenderExprError::Expression);
        };
        if self.span.start > span.start || self.span.end < span.end {
            return Err(RenderExprError::Expression);
        }
        let js = JsExpr::parse_render_in(allocator, allocator.alloc_str(source.as_str()), *span)
            .map_err(|_| RenderExprError::Expression)?;
        validate_render_regions(
            ExprRef::Js(js),
            self.regions.iter().map(|region| region.span),
        )?;
        Ok(js)
    }
}
