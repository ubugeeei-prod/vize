//! nuxt/nuxt-config-keys-order
//!
//! Reproduce `@nuxt/eslint-plugin` 1.16.0's config ordering and fixes, while
//! reporting the first authored inversion instead of the whole config object.
//! This includes official-module positions, the `$environment` group,
//! unknown-key collation, comment-preserving edits, and nested environments.

use super::{ScriptLintResult, ScriptRule, ScriptRuleMeta};
use crate::diagnostic::{Fix, LintDiagnostic, Severity, TextEdit};
use oxc_ast::ast::{
    Argument, ExportDefaultDeclarationKind, Expression, ObjectExpression, ObjectPropertyKind,
    Program, PropertyKey, Statement,
};
use oxc_span::GetSpan;
use vize_l0::{String, cstr};

mod comments;
mod support;
use support::{
    PropertyText, first_order_inversion, property_display_name, property_name,
    property_text_ranges, sort_named_segments,
};

static META: ScriptRuleMeta = ScriptRuleMeta {
    name: "nuxt/nuxt-config-keys-order",
    description: "Prefer recommended order of Nuxt config properties",
    default_severity: Severity::Error,
};

/// Sort direct properties in a default-exported Nuxt config object.
pub struct NuxtConfigKeysOrder;

impl ScriptRule for NuxtConfigKeysOrder {
    fn meta(&self) -> &'static ScriptRuleMeta {
        &META
    }

    #[inline]
    fn uses_ast(&self) -> bool {
        true
    }

    fn check_program<'a>(
        &self,
        program: &'a Program<'a>,
        source: &str,
        offset: usize,
        result: &mut ScriptLintResult,
    ) {
        for statement in &program.body {
            let Statement::ExportDefaultDeclaration(export) = statement else {
                continue;
            };
            let Some(object) = exported_object(&export.declaration) else {
                continue;
            };
            // Nuxt 2's official create-nuxt-app template orders `plugins`
            // before `buildModules` and `modules`, unlike the Nuxt 3 oracle
            // implemented by this rule. When the project explicitly opts into
            // Vize's Nuxt 2 compatibility mode, staying quiet is safer than
            // applying a contradictory Nuxt 3 fix.
            if declares_nuxt_2_compatibility(object) {
                continue;
            }
            report_sort(object, source, offset, result);
            report_environment_sorts(object, source, offset, result);
        }
    }
}

fn exported_object<'a>(
    declaration: &'a ExportDefaultDeclarationKind<'a>,
) -> Option<&'a ObjectExpression<'a>> {
    match declaration {
        ExportDefaultDeclarationKind::ObjectExpression(object) => Some(object),
        ExportDefaultDeclarationKind::CallExpression(call) => first_object_argument(call),
        ExportDefaultDeclarationKind::ParenthesizedExpression(parenthesized) => {
            object_from_expression(&parenthesized.expression)
        }
        _ => None,
    }
}

fn first_object_argument<'a>(
    call: &'a oxc_ast::ast::CallExpression<'a>,
) -> Option<&'a ObjectExpression<'a>> {
    match call.arguments.first()? {
        Argument::ObjectExpression(object) => Some(object),
        Argument::ParenthesizedExpression(parenthesized) => {
            object_from_expression(&parenthesized.expression)
        }
        _ => None,
    }
}

fn object_from_expression<'a>(expression: &'a Expression<'a>) -> Option<&'a ObjectExpression<'a>> {
    match expression {
        Expression::ObjectExpression(object) => Some(object),
        Expression::CallExpression(call) => first_object_argument(call),
        Expression::ParenthesizedExpression(parenthesized) => {
            object_from_expression(&parenthesized.expression)
        }
        _ => None,
    }
}

fn declares_nuxt_2_compatibility(object: &ObjectExpression<'_>) -> bool {
    object_property_object(object, "vize")
        .and_then(|vize| object_property_object(vize, "compatibility"))
        .and_then(|compatibility| object_property_value(compatibility, "nuxtVersion"))
        .is_some_and(expression_is_numeric_two)
}

fn object_property_object<'a>(
    object: &'a ObjectExpression<'a>,
    name: &str,
) -> Option<&'a ObjectExpression<'a>> {
    object_property_value(object, name).and_then(object_from_expression)
}

fn object_property_value<'a>(
    object: &'a ObjectExpression<'a>,
    name: &str,
) -> Option<&'a Expression<'a>> {
    // Read from the end so a later spread or computed key makes the value
    // unknown. Duplicate static declarations are also treated as ambiguous:
    // compatibility mode should only suppress this rule for unambiguous input.
    let mut value = None;
    for entry in object.properties.iter().rev() {
        let ObjectPropertyKind::ObjectProperty(property) = entry else {
            value?;
            continue;
        };
        if property.key.is_computed() {
            value?;
            continue;
        }
        if static_key_name(&property.key) == Some(name) {
            if value.is_some() {
                return None;
            }
            value = Some(&property.value);
        }
    }
    value
}

fn expression_is_numeric_two(expression: &Expression<'_>) -> bool {
    match expression {
        Expression::NumericLiteral(literal) => literal.value == 2.0,
        Expression::ParenthesizedExpression(parenthesized) => {
            expression_is_numeric_two(&parenthesized.expression)
        }
        _ => false,
    }
}

fn static_key_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(identifier) => Some(identifier.name.as_str()),
        PropertyKey::Identifier(identifier) => Some(identifier.name.as_str()),
        PropertyKey::StringLiteral(literal) | PropertyKey::StaticStringLiteral(literal) => {
            Some(crate::string_literal::text(literal))
        }
        PropertyKey::ParenthesizedExpression(parenthesized) => {
            static_expression_name(&parenthesized.expression)
        }
        _ => None,
    }
}

fn static_expression_name<'a>(expression: &'a Expression<'a>) -> Option<&'a str> {
    match expression {
        Expression::Identifier(identifier) => Some(identifier.name.as_str()),
        Expression::StringLiteral(literal) => Some(crate::string_literal::text(literal)),
        Expression::ParenthesizedExpression(parenthesized) => {
            static_expression_name(&parenthesized.expression)
        }
        _ => None,
    }
}

fn report_environment_sorts(
    object: &ObjectExpression<'_>,
    source: &str,
    offset: usize,
    result: &mut ScriptLintResult,
) {
    for entry in &object.properties {
        let ObjectPropertyKind::ObjectProperty(property) = entry else {
            continue;
        };
        let Some(name) = identifier_key_name(&property.key) else {
            continue;
        };
        if name.starts_with('$')
            && let Some(environment) = object_from_expression(&property.value)
        {
            report_sort(environment, source, offset, result);
        }
    }
}

fn report_sort(
    object: &ObjectExpression<'_>,
    source: &str,
    offset: usize,
    result: &mut ScriptLintResult,
) {
    if object.properties.len() < 2 {
        return;
    }

    let names = object
        .properties
        .iter()
        .map(|property| property_name(property, source))
        .collect::<Vec<_>>();
    let Some((misplaced_index, expected_after_index)) = first_order_inversion(&names) else {
        return;
    };
    let mut reordered = (0..object.properties.len()).collect::<Vec<_>>();
    sort_named_segments(&mut reordered, &names);

    // `None` means the property text could not be sliced. An unfixable comment
    // still reports; carrying it would attach the note to the wrong key.
    let Some(text) = property_text_ranges(object, source) else {
        return;
    };
    let fix = match text {
        PropertyText::Unfixable => None,
        PropertyText::Fixable {
            start,
            end,
            pieces,
            trailing_comma,
            separators,
        } => {
            let mut replacement = String::new("");
            for (slot, index) in reordered.iter().copied().enumerate() {
                let Some(piece) = pieces.get(index) else {
                    return;
                };
                if piece
                    .append_to(&mut replacement, slot + 1 < pieces.len() || trailing_comma)
                    .is_none()
                {
                    return;
                }
                if let Some(separator) = separators.get(slot) {
                    replacement.push_str(separator);
                }
            }
            Some((start, end, replacement))
        }
    };
    let (Some(misplaced_property), Some(expected_after_property)) = (
        object.properties.get(misplaced_index),
        object.properties.get(expected_after_index),
    ) else {
        return;
    };
    let display_name = |property, index: usize| {
        property_display_name(property, source)
            .or_else(|| names.get(index).cloned().flatten())
            .unwrap_or_else(|| "unknown".into())
    };
    let misplaced = display_name(misplaced_property, misplaced_index);
    let expected_after = display_name(expected_after_property, expected_after_index);
    let misplaced_span = misplaced_property.span();
    let start = offset as u32 + misplaced_span.start;
    let end = offset as u32 + misplaced_span.end;
    let mut diagnostic = LintDiagnostic::error(
        META.name,
        cstr!("Expected config key \"{misplaced}\" to come after \"{expected_after}\""),
        start,
        end,
    );
    if let Some((range_start, range_end, replacement)) = fix {
        diagnostic = diagnostic.with_fix(Fix::new(
            "Sort Nuxt config keys",
            TextEdit::replace(
                offset as u32 + range_start as u32,
                offset as u32 + range_end as u32,
                replacement,
            ),
        ));
    }
    result.add_diagnostic(diagnostic);
}

fn identifier_key_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(identifier) => Some(identifier.name.as_str()),
        PropertyKey::Identifier(identifier) => Some(identifier.name.as_str()),
        PropertyKey::ParenthesizedExpression(parenthesized) => {
            identifier_expression_name(&parenthesized.expression)
        }
        _ => None,
    }
}

fn identifier_expression_name<'a>(expression: &'a Expression<'a>) -> Option<&'a str> {
    match expression {
        Expression::Identifier(identifier) => Some(identifier.name.as_str()),
        Expression::ParenthesizedExpression(parenthesized) => {
            identifier_expression_name(&parenthesized.expression)
        }
        _ => None,
    }
}

#[cfg(test)]
mod comma_tests;
#[cfg(test)]
mod comment_tests;
#[cfg(test)]
mod tests;
