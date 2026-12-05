//! Call mutators and their runtime receiver ownership.
use crate::rules::script::component_bindings::runtime_symbol;
use oxc_ast::ast::{Argument, CallExpression, Expression};
use oxc_semantic::Scoping;

const MUTATING_ARRAY_METHODS: &[&str] = &[
    "push",
    "pop",
    "shift",
    "unshift",
    "reverse",
    "splice",
    "sort",
    "copyWithin",
    "fill",
];

pub(in crate::rules::vue::no_mutating_props) fn mutating_call_target<'a>(
    call: &'a CallExpression<'a>,
) -> Option<&'a Expression<'a>> {
    let (object, property) = static_call_member(&call.callee)?;

    if MUTATING_ARRAY_METHODS.contains(&property) {
        return Some(object);
    }

    if property == "assign"
        && is_identifier_named(object, "Object")
        && let Some(argument) = call.arguments.first().and_then(Argument::as_expression)
    {
        return Some(argument);
    }

    None
}

fn static_call_member<'a>(callee: &'a Expression<'a>) -> Option<(&'a Expression<'a>, &'a str)> {
    match callee.get_inner_expression() {
        Expression::StaticMemberExpression(member) => {
            Some((&member.object, member.property.name.as_str()))
        }
        Expression::ComputedMemberExpression(member) => match member
            .expression
            .get_inner_expression()
        {
            Expression::StringLiteral(property) => Some((&member.object, property.value.as_str())),
            _ => None,
        },
        _ => None,
    }
}

fn is_identifier_named(expression: &Expression<'_>, expected: &str) -> bool {
    matches!(
        expression.get_inner_expression(),
        Expression::Identifier(identifier) if identifier.name.as_str() == expected
    )
}

/// A local Object method is not the global mutator. Template-only callers keep
/// their existing syntax contract; parsed script consumers share this scope check.
pub(in crate::rules::vue::no_mutating_props) fn scoped_mutating_call_target<'a>(
    call: &'a CallExpression<'a>,
    scoping: &Scoping,
) -> Option<&'a Expression<'a>> {
    let target = mutating_call_target(call)?;
    if let Some((object, "assign")) = static_call_member(&call.callee)
        && let Expression::Identifier(identifier) = object.get_inner_expression()
        && identifier.name == "Object"
        && runtime_symbol(scoping, identifier).is_some()
    {
        return None;
    }
    Some(target)
}
