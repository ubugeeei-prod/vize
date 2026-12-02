//! Transfer value tags from their original syntax, before authored props.

use oxc_allocator::CloneIn;
use oxc_ast::ast::{
    Expression, IdentifierName, JSXElementName, JSXMemberExpression, JSXMemberExpressionObject,
    StaticMemberExpression,
};
use vize_l0::{Box, ensure_sufficient_stack};
use vize_l2::op::{CalleeValue, ComponentCallee, ComponentChildren};

use super::{Cx, JsxRefusal, render_expr, syntax::SyntaxSink};

pub(super) fn direct<'a>(
    cx: &Cx<'a, '_, impl SyntaxSink>,
    name: &JSXElementName<'_>,
    children: ComponentChildren,
) -> Result<ComponentCallee<'a>, JsxRefusal> {
    let ast = match name {
        JSXElementName::IdentifierReference(reference) => {
            Expression::Identifier(oxc_allocator::Box::new_in(
                reference
                    .as_ref()
                    .clone_in_with_semantic_ids(cx.allocator.as_oxc()),
                cx.allocator.as_oxc(),
            ))
        }
        JSXElementName::MemberExpression(value) => member(cx, value),
        _ => return Err(JsxRefusal::Tag),
    };
    let expression = render_expr::retain(cx, ast)?;
    Ok(ComponentCallee::DirectValue(
        Box::new_in(
            CalleeValue {
                expression,
                span: expression.span(),
            },
            &cx.allocator,
        ),
        children,
    ))
}

fn member<'a>(cx: &Cx<'a, '_, impl SyntaxSink>, value: &JSXMemberExpression<'_>) -> Expression<'a> {
    ensure_sufficient_stack(|| {
        let allocator = cx.allocator.as_oxc();
        let object = match &value.object {
            JSXMemberExpressionObject::IdentifierReference(reference) => {
                Expression::Identifier(oxc_allocator::Box::new_in(
                    reference.as_ref().clone_in_with_semantic_ids(allocator),
                    allocator,
                ))
            }
            JSXMemberExpressionObject::MemberExpression(inner) => member(cx, inner),
            JSXMemberExpressionObject::ThisExpression(this) => {
                Expression::ThisExpression(oxc_allocator::Box::new_in(
                    this.as_ref().clone_in_with_semantic_ids(allocator),
                    allocator,
                ))
            }
        };
        Expression::StaticMemberExpression(oxc_allocator::Box::new_in(
            StaticMemberExpression {
                node_id: value.node_id.clone(),
                span: value.span,
                object,
                property: IdentifierName {
                    node_id: value.property.node_id.clone(),
                    span: value.property.span,
                    name: value.property.name.clone_in(allocator).into(),
                },
                optional: false,
            },
            allocator,
        ))
    })
}
