//! Shared walks over component option objects.

use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{ExportDefaultDeclarationKind, Expression, ObjectExpression, PropertyKey};
use oxc_ast::{AstKind, AstType};
use oxc_span::{GetSpan, Span};
use vize_l0::String;

pub(super) fn component_names(program: &oxc_ast::ast::Program<'_>) -> Vec<(String, Span)> {
    let mut names = Vec::new();
    each_component_object(program, |object| {
        for property in &object.properties {
            let oxc_ast::ast::ObjectPropertyKind::ObjectProperty(property) = property else {
                continue;
            };
            if property_name(&property.key) != Some("name") {
                continue;
            }
            let Expression::StringLiteral(literal) = &property.value else {
                continue;
            };
            names.push((String::from(literal.value.as_str()), literal.span));
        }
    });
    names
}

pub(super) fn component_options(program: &oxc_ast::ast::Program<'_>) -> Vec<(String, Span)> {
    let mut options = Vec::new();
    each_component_object(program, |object| {
        for property in &object.properties {
            let oxc_ast::ast::ObjectPropertyKind::ObjectProperty(property) = property else {
                continue;
            };
            if let Some(name) = property_name(&property.key) {
                options.push((String::from(name), property.key.span()));
            }
        }
    });
    options
}

fn each_component_object(
    program: &oxc_ast::ast::Program<'_>,
    mut visit: impl FnMut(&ObjectExpression<'_>),
) {
    ScriptPass::visit(ComponentObjects(&mut visit), Root::Program(program));
}

/// Component option objects: `defineComponent`/`defineNuxtComponent`/
/// `defineOptions` arguments and `export default` objects.
pub(crate) struct ComponentObjects<'f>(&'f mut dyn FnMut(&ObjectExpression<'_>));

impl<'n> NodeRule<'n> for ComponentObjects<'_> {
    const ENTER: &'static [AstType] = &[AstType::CallExpression, AstType::ExportDefaultDeclaration];
    const TYPES: TypeSyntax = TypeSyntax::RuntimeOnly;

    fn enter(
        &mut self,
        kind: AstKind<'n>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        match kind {
            AstKind::CallExpression(call) => {
                if matches!(
                    callee_name(&call.callee),
                    Some("defineComponent" | "defineNuxtComponent" | "defineOptions")
                ) && let Some(oxc_ast::ast::Argument::ObjectExpression(object)) =
                    call.arguments.first()
                {
                    (self.0)(object);
                }
            }
            AstKind::ExportDefaultDeclaration(declaration) => {
                if let Some(object) = object_of_export(&declaration.declaration) {
                    (self.0)(object);
                }
            }
            _ => {}
        }
        Walk::Children
    }
}

pub(super) fn callee_name<'a>(callee: &'a Expression<'a>) -> Option<&'a str> {
    match callee.get_inner_expression() {
        Expression::Identifier(identifier) => Some(identifier.name.as_str()),
        _ => None,
    }
}

pub(super) fn callee_span(callee: &Expression<'_>) -> Span {
    match callee.get_inner_expression() {
        Expression::Identifier(identifier) => identifier.span,
        _ => callee.span(),
    }
}

fn property_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(identifier) => Some(identifier.name.as_str()),
        PropertyKey::StringLiteral(literal) => Some(literal.value.as_str()),
        _ => None,
    }
}

fn object_of_export<'a>(
    declaration: &'a ExportDefaultDeclarationKind<'a>,
) -> Option<&'a ObjectExpression<'a>> {
    match declaration {
        ExportDefaultDeclarationKind::ObjectExpression(object) => Some(object),
        ExportDefaultDeclarationKind::TSAsExpression(expression) => {
            object_of(&expression.expression)
        }
        ExportDefaultDeclarationKind::TSSatisfiesExpression(expression) => {
            object_of(&expression.expression)
        }
        ExportDefaultDeclarationKind::ParenthesizedExpression(expression) => {
            object_of(&expression.expression)
        }
        _ => None,
    }
}

fn object_of<'a>(expression: &'a Expression<'a>) -> Option<&'a ObjectExpression<'a>> {
    match expression {
        Expression::ObjectExpression(object) => Some(object),
        Expression::ParenthesizedExpression(expression) => object_of(&expression.expression),
        Expression::TSAsExpression(expression) => object_of(&expression.expression),
        Expression::TSSatisfiesExpression(expression) => object_of(&expression.expression),
        _ => None,
    }
}
