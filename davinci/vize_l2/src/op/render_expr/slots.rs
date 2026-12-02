//! Explicit retained-slot roles over the current original AST, without reparsing.

use super::{ExprRef, RenderExprError, validate_regions};
use oxc_ast::ast::Expression;
use vize_l0::Span;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RetainedSlotRole {
    DefaultValue,
    ObjectProperties,
}

/// Validate a declared function value or property sequence. Zero JSX roots are
/// allowed here; every present maximal root must still match exactly in order.
pub fn validate_retained_slot_regions(
    expression: ExprRef<'_>,
    spans: impl IntoIterator<Item = Span>,
    role: RetainedSlotRole,
) -> Result<(), RenderExprError> {
    let ExprRef::Js(js) = expression else {
        return Err(RenderExprError::Expression);
    };
    match (role, js.ast.get_inner_expression()) {
        (
            RetainedSlotRole::DefaultValue,
            Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_),
        )
        | (RetainedSlotRole::ObjectProperties, Expression::ObjectExpression(_)) => {}
        _ => return Err(RenderExprError::Expression),
    }
    validate_regions(expression, spans, false)
}

/// File-absolute interior brace bounds of the retained root object, including
/// authored comments and whitespace. This reads current syntax, not provenance
/// or native admission, and performs no parse or JSX traversal.
pub fn object_properties(expression: ExprRef<'_>) -> Result<Span, RenderExprError> {
    let ExprRef::Js(js) = expression else {
        return Err(RenderExprError::Expression);
    };
    let Expression::ObjectExpression(object) = js.ast.get_inner_expression() else {
        return Err(RenderExprError::Expression);
    };
    let relative = js
        .ast_span_to_source(object.span)
        .ok_or(RenderExprError::Expression)?;
    let bytes = js
        .source
        .get(relative.start as usize..relative.end as usize)
        .ok_or(RenderExprError::Expression)?;
    bytes
        .strip_prefix('{')
        .and_then(|body| body.strip_suffix('}'))
        .ok_or(RenderExprError::Expression)?;
    let start = relative
        .start
        .checked_add(1)
        .ok_or(RenderExprError::Expression)?;
    let end = relative
        .end
        .checked_sub(1)
        .ok_or(RenderExprError::Expression)?;
    if start > end {
        return Err(RenderExprError::Expression);
    }
    js.authored_span(Span::new(start, end))
        .ok_or(RenderExprError::Expression)
}
