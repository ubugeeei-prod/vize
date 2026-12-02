//! Keyed row effects whose only reactive input selects one row.

use oxc_ast::ast::{Expression, ObjectPropertyKind};
use oxc_span::GetSpan;
use vize_atelier_core::{SimpleExpressionNode, retained::retained_whole_expression};
use vize_carton::{String, ToCompactString, cstr};

use super::context::GenerateContext;
use crate::ir::{ForIRNode, OperationNode};

pub(super) struct Selector<'b, 'a> {
    pub(super) operation: &'b OperationNode<'a>,
    pub(super) name: String,
    pub(super) key: String,
    source: String,
}

pub(super) fn collect<'b, 'a>(node: &'b ForIRNode<'a>) -> std::vec::Vec<Selector<'b, 'a>> {
    let mut selectors = std::vec::Vec::new();
    let Some(key) = node.key_prop.as_ref().filter(|_| !node.once) else {
        return selectors;
    };
    if node.render.effect.is_empty()
        || node.render.operation.iter().any(|op| matches!(op, OperationNode::Directive(directive) if directive.name == "model"))
        || node.render.effect.iter().flat_map(|effect| &effect.operations).any(|op| matches!(op, OperationNode::SetProp(prop) if prop.tag == "select" && prop.prop.key.content == "value"))
    {
        return selectors;
    }
    let Some(value) = node.value.as_ref() else {
        return selectors;
    };
    // Complex binding patterns retain the ordinary row effects. Their defaults
    // and computed reads may depend on more than the key comparison.
    if !vize_atelier_core::steps::expression::is_simple_identifier(value.content) {
        return selectors;
    }
    let aliases = [
        Some(value.content),
        node.key.as_ref().map(|n| n.content),
        node.index.as_ref().map(|n| n.content),
    ];
    if aliases.iter().flatten().any(|alias| alias.contains('\\')) {
        return selectors;
    }
    for effect in &node.render.effect {
        for operation in &effect.operations {
            let OperationNode::SetProp(prop) = operation else {
                continue;
            };
            if node.render.operation.iter().any(|op| matches!(op, OperationNode::SetProp(ordered) if ordered.element == prop.element)) {
                continue;
            }
            let [expression] = prop.prop.values.as_slice() else {
                continue;
            };
            if expression.is_static
                || !prop.prop.key.is_static
                || prop.prop_modifier
                || super::expression::is_simple_path_expression(expression.content.trim())
                || super::expression::is_literal_expression(expression.content.trim())
            {
                continue;
            }
            let Some(source) = with_ast(expression, |ast| {
                analyze(
                    ast,
                    expression.content,
                    key.content.trim(),
                    &aliases,
                    prop.prop.key.content == "class"
                        && prop.namespace == vize_atelier_core::Namespace::Html,
                )
            })
            .flatten() else {
                continue;
            };
            if !super::expression::is_simple_path_expression(key.content.trim())
                && !with_ast(key, |ast| path_root(ast).is_some()).unwrap_or(false)
            {
                continue;
            }
            selectors.push(Selector {
                operation,
                name: cstr!("_selector{}_{}", node.id, selectors.len()),
                key: String::default(),
                source,
            });
        }
    }
    selectors
}

pub(super) fn with_ast<T>(
    node: &SimpleExpressionNode<'_>,
    inspect: impl FnOnce(&Expression<'_>) -> T,
) -> Option<T> {
    if let Some(retained) = retained_whole_expression(node) {
        return Some(inspect(retained.ast));
    }
    let allocator = vize_atelier_core::expr_parse_probe::parse_arena();
    let ast = oxc_parser::Parser::new(
        &allocator,
        node.content,
        oxc_span::SourceType::ts().with_module(true),
    )
    .parse_expression()
    .ok()?;
    Some(inspect(&ast))
}

fn path_root<'e>(expression: &'e Expression<'_>) -> Option<&'e str> {
    match expression {
        Expression::Identifier(name) => Some(name.name.as_str()),
        Expression::StaticMemberExpression(member) if !member.optional => path_root(&member.object),
        Expression::ParenthesizedExpression(paren) => path_root(&paren.expression),
        _ => None,
    }
}

fn text<'s>(source: &'s str, expression: &Expression<'_>) -> Option<&'s str> {
    let span = expression.span();
    source.get(span.start as usize..span.end as usize)
}

fn comparison(
    expression: &Expression<'_>,
    source: &str,
    key: &str,
    aliases: &[Option<&str>],
) -> Option<String> {
    let Expression::BinaryExpression(binary) = expression else {
        return None;
    };
    if binary.operator.as_str() != "===" {
        return None;
    }
    let other = if text(source, &binary.left)? == key {
        &binary.right
    } else if text(source, &binary.right)? == key {
        &binary.left
    } else {
        return None;
    };
    let root = path_root(other)?;
    if aliases.iter().flatten().any(|alias| *alias == root) {
        return None;
    }
    Some(text(source, other)?.to_compact_string())
}

fn literal(expression: &Expression<'_>) -> bool {
    matches!(
        expression,
        Expression::StringLiteral(_)
            | Expression::NumericLiteral(_)
            | Expression::BooleanLiteral(_)
            | Expression::NullLiteral(_)
    )
}

fn analyze(
    expression: &Expression<'_>,
    source: &str,
    key: &str,
    aliases: &[Option<&str>],
    class: bool,
) -> Option<String> {
    match expression {
        Expression::ParenthesizedExpression(paren) => {
            analyze(&paren.expression, source, key, aliases, class)
        }
        Expression::ConditionalExpression(conditional)
            if literal(&conditional.consequent) && literal(&conditional.alternate) =>
        {
            comparison(&conditional.test, source, key, aliases)
        }
        Expression::ObjectExpression(object) if class => {
            let [ObjectPropertyKind::ObjectProperty(property)] = object.properties.as_slice()
            else {
                return None;
            };
            if property.computed || property.method || property.shorthand {
                return None;
            }
            comparison(&property.value, source, key, aliases)
        }
        _ => comparison(expression, source, key, aliases),
    }
}

impl Selector<'_, '_> {
    pub(super) fn declare(&self, ctx: &mut GenerateContext) {
        ctx.use_helper("createSelector");
        let source = ctx.resolve_expression(&self.source);
        ctx.push_line_fmt(format_args!(
            "const {} = _createSelector(() => ({}))",
            self.name, source
        ));
    }

    pub(super) fn emit(
        &self,
        ctx: &mut GenerateContext,
        templates: &vize_carton::FxHashMap<usize, usize>,
    ) {
        ctx.push_line_fmt(format_args!("{}({}, () => {{", self.name, self.key));
        ctx.indent();
        super::operations::generate_operation(ctx, self.operation, templates);
        ctx.deindent();
        ctx.push_line("})");
    }
}
