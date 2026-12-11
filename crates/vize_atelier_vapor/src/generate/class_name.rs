//! Static HTML class fragments in loop rows, independent of selector matching.

use oxc_ast::ast::{Expression, ObjectPropertyKind};
use oxc_ast_visit::Visit;
use oxc_span::GetSpan;
use vize_atelier_core::{SimpleExpressionNode, codegen::document::EmitDocument};
use vize_carton::{String, ToCompactString, cstr};

use super::context::GenerateContext;

pub(super) fn call(
    ctx: &mut GenerateContext,
    element: usize,
    expression: &SimpleExpressionNode<'_>,
) -> Option<EmitDocument> {
    let (condition, class) = super::selectors::with_ast(expression, |ast| {
        let (condition, class) = fragment(ast)?;
        let span = condition.span();
        let source = expression
            .content
            .get(span.start as usize..span.end as usize)?;
        let resolved = if vize_atelier_core::retained::retained_whole_expression(expression)
            .is_some_and(|js| vize_atelier_core::retained::js_module_compatible(&js))
        {
            let mut collector = super::expression::ExpressionRewriteCollector::new(ctx, false);
            collector.visit_expression(condition);
            super::expression::apply_rewrites(source, collector.rewrites, span.start as usize)
        } else {
            ctx.resolve_expression(source)
        };
        Some((resolved, class))
    })??;
    ctx.use_helper("setClassName");
    let class = super::escape_js_string_literal(&class);
    let mut call = EmitDocument::plain(&cstr!("_setClassName(n{element}, (("));
    call.push_spanned(&ctx.spanned_at(&condition, ctx.unit_of(expression)));
    call.push_str(&cstr!(") ? 1 : 0), \"{class}\")"));
    Some(call)
}

fn fragment<'e, 'a>(expression: &'e Expression<'a>) -> Option<(&'e Expression<'a>, String)> {
    let (condition, class) = match expression {
        Expression::ParenthesizedExpression(paren) => return fragment(&paren.expression),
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
    Some((condition, class))
}
