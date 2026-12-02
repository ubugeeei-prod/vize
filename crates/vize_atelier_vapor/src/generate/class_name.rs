//! Static HTML class fragments in loop rows, independent of selector matching.

use oxc_ast::ast::{Expression, ObjectPropertyKind};
use oxc_span::GetSpan;
use vize_atelier_core::{SimpleExpressionNode, codegen::document::EmitDocument};
use vize_carton::{String, ToCompactString, cstr};

use super::context::GenerateContext;

pub(super) fn call(
    ctx: &mut GenerateContext,
    element: usize,
    expression: &SimpleExpressionNode<'_>,
) -> Option<EmitDocument> {
    let allocator = vize_atelier_core::expr_parse_probe::parse_arena();
    let (condition, class) = super::selectors::with_ast(&allocator, expression, |ast| {
        fragment(ast, expression.content)
    })??;
    ctx.use_helper("setClassName");
    let condition = ctx.resolve_expression(&condition);
    let class = super::escape_js_string_literal(&class);
    let mut call = EmitDocument::plain(&cstr!("_setClassName(n{element}, (("));
    call.push_spanned(&ctx.spanned_at(&condition, ctx.unit_of(expression)));
    call.push_str(&cstr!(") ? 1 : 0), \"{class}\")"));
    Some(call)
}

fn fragment(expression: &Expression<'_>, source: &str) -> Option<(String, String)> {
    let (condition, class) = match expression {
        Expression::ParenthesizedExpression(paren) => return fragment(&paren.expression, source),
        Expression::ConditionalExpression(conditional) => {
            let (Expression::StringLiteral(yes), Expression::StringLiteral(no)) =
                (&conditional.consequent, &conditional.alternate)
            else {
                return None;
            };
            if !no.value.is_empty() {
                return None;
            }
            (&conditional.test, yes.value.to_compact_string())
        }
        Expression::ObjectExpression(object) => {
            let [ObjectPropertyKind::ObjectProperty(property)] = object.properties.as_slice()
            else {
                return None;
            };
            if property.computed || property.method || property.shorthand {
                return None;
            }
            (
                &property.value,
                property.key.static_name()?.to_compact_string(),
            )
        }
        _ => return None,
    };
    let span = condition.span();
    Some((
        source
            .get(span.start as usize..span.end as usize)?
            .to_compact_string(),
        class,
    ))
}
