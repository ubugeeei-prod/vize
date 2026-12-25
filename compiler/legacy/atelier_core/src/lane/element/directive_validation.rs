//! Diagnose malformed authored directive values before expression rewriting.
use vize_shared_lib::expression_guard::scan::is_ecmascript_whitespace;

use super::TransformContext;
use crate::{
    ElementNode, ElementType, ExpressionNode, PropNode, SourceLocation, errors::ErrorCode,
};

pub(super) fn validate_bind_values(ctx: &mut TransformContext<'_>, el: &ElementNode<'_>) {
    for prop in &el.props {
        let PropNode::Directive(dir) = prop else {
            continue;
        };
        if dir.name != "bind" || el.tag_type == ElementType::Template {
            continue;
        }
        // These selectors are consumed by Vue's special outlet and dynamic
        // component transforms rather than the general binding transform.
        if let Some(ExpressionNode::Simple(arg)) = &dir.arg
            && arg.is_static
            && ((el.tag_type == ElementType::Slot && arg.content == "name")
                || (matches!(el.tag, "component" | "Component") && arg.content == "is"))
        {
            continue;
        }
        let missing = match &dir.exp {
            None => true,
            Some(ExpressionNode::Simple(exp)) => {
                // JSX can synthesize a static string literal for textContent;
                // an empty literal is a value, unlike a missing expression.
                !exp.is_static
                    && dir.arg.is_some()
                    && exp.content.chars().all(is_ecmascript_whitespace)
            }
            Some(ExpressionNode::Compound(_)) => false,
        };
        if !missing {
            continue;
        }
        // A static no-value argument already acquired its shorthand
        // expression in the parser. A dynamic argument never can.
        if dir.exp.is_none()
            && let Some(ExpressionNode::Simple(arg)) = &dir.arg
            && !arg.is_static
        {
            let span = arg.loc.span;
            ctx.on_error_with_message(
                ErrorCode::VBindSameNameShorthand,
                "v-bind with same-name shorthand only allows static argument.",
                Some(SourceLocation::new(
                    span.start.saturating_sub(1),
                    if ctx.source.as_bytes().get(span.end as usize) == Some(&b']') {
                        span.end.saturating_add(1)
                    } else {
                        span.end
                    },
                )),
            );
        }
        ctx.on_error(ErrorCode::VBindNoExpression, Some(dir.loc.clone()));
    }
}
