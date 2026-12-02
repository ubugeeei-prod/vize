//! A host-language expression whose nested render roots execute lazily.

mod roots;
mod slots;
mod typescript;

pub use roots::fragments;
pub use slots::{RetainedSlotRole, object_properties, validate_retained_slot_regions};
pub use typescript::contains_typescript;

use oxc_ast::ast::{JSXElement, JSXFragment};
use oxc_ast_visit::{Visit, walk};
use oxc_span::GetSpan;
use vize_l0::expression_guard::is_expression_trailing_trivia;
use vize_l0::{Span, Vec, ensure_sufficient_stack};

use super::Region;
use crate::expr::{ExprRef, JsExpr};

/// Retain the complete host expression and replace only its maximal render roots.
/// The enclosing op declares child/probe, default-function or property-sequence use.
///
/// The host owns evaluation order, callbacks, parameters, receivers and control
/// flow. Regions substitute at their authored spans only when that host syntax
/// executes. Neither the expression nor its regions may escape into a hoist or
/// evaluate eagerly. Child/probe uses receive complete child normalization;
/// retained-slot uses preserve the original function or property sequence.
#[derive(Debug)]
pub struct RenderExprOp<'a> {
    /// A retained host AST; explicit host-use ops alone admit nested JSX.
    pub expression: ExprRef<'a>,
    /// Every maximal JSX element/fragment, in disjoint authored order.
    pub regions: Vec<'a, RenderExprRegion<'a>>,
    /// The authored owner, including any expression-container delimiters.
    pub span: Span,
}

/// One lazy replacement, owned exclusively by its host expression.
#[derive(Debug)]
pub struct RenderExprRegion<'a> {
    /// The exact file-absolute span of one maximal JSX element or fragment.
    pub span: Span,
    /// Its lowered render operations; fragments may contain several or none.
    pub region: Region<'a>,
}

/// A host expression and its region coordinates do not describe the same syntax.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RenderExprError {
    /// The payload lacks retained JS, exact authored bytes or its declared
    /// retained-slot root shape.
    Expression,
    /// Ordinary render/probe uses require a JSX root; plain values use `ui.jsx-child`.
    Empty,
    /// A region is empty, unordered, overlapping, out of bounds or cuts UTF-8.
    Region,
    /// The ordered regions do not exactly match the maximal JSX roots.
    Roots,
}

/// Check the complete replacement contract without reparsing or a scratch table.
pub fn validate_render_regions<'a>(
    expression: ExprRef<'a>,
    spans: impl IntoIterator<Item = Span>,
) -> Result<(), RenderExprError> {
    validate_regions(expression, spans, true)
}

fn validate_regions<'a>(
    expression: ExprRef<'a>,
    spans: impl IntoIterator<Item = Span>,
    require_region: bool,
) -> Result<(), RenderExprError> {
    let ExprRef::Js(js) = expression else {
        return Err(RenderExprError::Expression);
    };
    if js
        .span
        .end
        .checked_sub(js.span.start)
        .map(|len| len as usize)
        != Some(js.source.len())
    {
        return Err(RenderExprError::Expression);
    }
    let root = js
        .ast_span_to_source(js.ast.span())
        .ok_or(RenderExprError::Expression)?;
    if !js
        .source
        .get(..root.start as usize)
        .is_some_and(is_expression_trailing_trivia)
        || !js
            .source
            .get(root.end as usize..)
            .is_some_and(is_expression_trailing_trivia)
    {
        return Err(RenderExprError::Expression);
    }
    let mut spans = spans.into_iter().peekable();
    if require_region && spans.peek().is_none() {
        return Err(RenderExprError::Empty);
    }
    let mut roots = Roots {
        js,
        spans,
        previous: None,
        error: None,
    };
    ensure_sufficient_stack(|| roots.visit_expression(js.ast));
    if let Some(error) = roots.error {
        return Err(error);
    }
    if roots.spans.next().is_some() {
        return Err(RenderExprError::Roots);
    }
    Ok(())
}

struct Roots<'a, I> {
    js: &'a JsExpr<'a>,
    spans: I,
    previous: Option<Span>,
    error: Option<RenderExprError>,
}

impl<I: Iterator<Item = Span>> Roots<'_, I> {
    fn root(&mut self, ast: oxc_span::Span) {
        if self.error.is_some() {
            return;
        }
        let Some(actual) = self.spans.next() else {
            self.error = Some(RenderExprError::Roots);
            return;
        };
        let decoded = self.js.ast_span_to_source(ast);
        let expected = decoded.and_then(|span| self.js.authored_span(span));
        let relative = actual
            .start
            .checked_sub(self.js.span.start)
            .zip(actual.end.checked_sub(self.js.span.start));
        if actual.start >= actual.end
            || actual.end > self.js.span.end
            || self
                .previous
                .is_some_and(|previous| actual.start < previous.end)
            || relative.is_none_or(|(start, end)| {
                self.js.source.get(start as usize..end as usize).is_none()
            })
        {
            self.error = Some(RenderExprError::Region);
        } else if expected != Some(actual) {
            self.error = Some(RenderExprError::Roots);
        }
        self.previous = Some(actual);
    }
}

impl<'a, I: Iterator<Item = Span>> Visit<'a> for Roots<'a, I> {
    fn visit_expression(&mut self, it: &oxc_ast::ast::Expression<'a>) {
        if self.error.is_none() {
            ensure_sufficient_stack(|| walk::walk_expression(self, it));
        }
    }

    fn visit_statement(&mut self, it: &oxc_ast::ast::Statement<'a>) {
        if self.error.is_none() {
            ensure_sufficient_stack(|| walk::walk_statement(self, it));
        }
    }

    // Do not descend: nested JSX belongs to this region's own lowering.
    fn visit_jsx_element(&mut self, it: &JSXElement<'a>) {
        self.root(it.span);
    }
    fn visit_jsx_fragment(&mut self, it: &JSXFragment<'a>) {
        self.root(it.span);
    }
}

const _: () = assert!(!core::mem::needs_drop::<RenderExprOp<'static>>());
const _: () = assert!(!core::mem::needs_drop::<RenderExprRegion<'static>>());
#[cfg(target_pointer_width = "64")]
const _: () = {
    assert!(core::mem::size_of::<RenderExprOp<'_>>() == 48);
    assert!(core::mem::size_of::<RenderExprRegion<'_>>() == 32);
};
