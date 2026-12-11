//! Prop name collection shared by the configurable prop rules.

use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{
    Argument, ArrayExpressionElement, CallExpression, ExportDefaultDeclaration,
    ExportDefaultDeclarationKind, Expression, ObjectExpression, ObjectPropertyKind, Program,
    PropertyKey,
};
use oxc_ast::{AstKind, AstType};
use oxc_span::{GetSpan, Span};
use vize_l0::String;

pub(super) struct Group {
    pub(super) anchor: Span,
    pub(super) props: Vec<(String, Span)>,
}

pub(super) fn groups(program: &Program<'_>) -> Vec<Group> {
    let collector = Collector {
        program,
        groups: Vec::new(),
    };
    ScriptPass::walk(collector, Root::Program(program))
        .map(|(collector, _)| collector.groups)
        .unwrap_or_default()
}

pub(super) fn unique_count(props: &[(String, Span)]) -> usize {
    let mut names: Vec<&str> = props.iter().map(|(name, _)| name.as_str()).collect();
    names.sort_unstable();
    names.dedup();
    names.len()
}

pub(crate) struct Collector<'a> {
    program: &'a Program<'a>,
    groups: Vec<Group>,
}

impl<'a> Collector<'a> {
    fn on_call_expression(&mut self, call: &CallExpression<'_>) {
        match callee_name(&call.callee) {
            Some("defineProps") => {
                self.groups.push(Group {
                    anchor: callee_span(&call.callee),
                    props: define_props(self.program, call),
                });
            }
            Some("defineComponent" | "defineNuxtComponent") => {
                if let Some(Argument::ObjectExpression(object)) = call.arguments.first() {
                    self.options_props(object);
                }
            }
            _ => {}
        }
    }

    fn on_export_default_declaration(&mut self, declaration: &ExportDefaultDeclaration<'_>) {
        if let Some(object) = object_of_export(&declaration.declaration) {
            self.options_props(object);
        }
    }
}

impl<'a, 'n> NodeRule<'n> for Collector<'a> {
    const ENTER: &'static [AstType] = &[AstType::CallExpression, AstType::ExportDefaultDeclaration];
    const TYPES: TypeSyntax = TypeSyntax::RuntimeOnly;

    fn enter(
        &mut self,
        kind: AstKind<'n>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        match kind {
            AstKind::CallExpression(it) => self.on_call_expression(it),
            AstKind::ExportDefaultDeclaration(it) => self.on_export_default_declaration(it),
            _ => {}
        }
        Walk::Children
    }
}

impl<'a> Collector<'a> {
    fn options_props(&mut self, object: &ObjectExpression<'_>) {
        for property in &object.properties {
            let ObjectPropertyKind::ObjectProperty(property) = property else {
                continue;
            };
            if property_name(&property.key) != Some("props") {
                continue;
            }
            let props = match &property.value {
                Expression::ObjectExpression(props) => object_keys(props),
                Expression::ArrayExpression(array) => array_names(array),
                _ => Vec::new(),
            };
            self.groups.push(Group {
                anchor: property.key.span(),
                props,
            });
        }
    }
}

fn define_props(program: &Program<'_>, call: &CallExpression<'_>) -> Vec<(String, Span)> {
    if let Some(types) = &call.type_arguments
        && let Some(ty) = types.params.first()
    {
        return super::props_type::props_from_type(program, ty, 4);
    }
    call.arguments
        .first()
        .map(runtime_argument)
        .unwrap_or_default()
}

fn runtime_argument(argument: &Argument<'_>) -> Vec<(String, Span)> {
    match argument {
        Argument::ObjectExpression(object) => object_keys(object),
        Argument::ArrayExpression(array) => array_names(array),
        _ => Vec::new(),
    }
}

fn object_keys(object: &ObjectExpression<'_>) -> Vec<(String, Span)> {
    object
        .properties
        .iter()
        .filter_map(|property| {
            let ObjectPropertyKind::ObjectProperty(property) = property else {
                return None;
            };
            super::props_type::named(&property.key)
        })
        .collect()
}

fn array_names(array: &oxc_ast::ast::ArrayExpression<'_>) -> Vec<(String, Span)> {
    array
        .elements
        .iter()
        .filter_map(|element| {
            let ArrayExpressionElement::StringLiteral(literal) = element else {
                return None;
            };
            Some((String::from(literal.value.as_str()), literal.span))
        })
        .collect()
}

fn callee_name<'a>(callee: &'a Expression<'a>) -> Option<&'a str> {
    match callee.get_inner_expression() {
        Expression::Identifier(identifier) => Some(identifier.name.as_str()),
        _ => None,
    }
}

fn callee_span(callee: &Expression<'_>) -> Span {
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
