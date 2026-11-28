//! Static object/class members retain authored key and complete member spans.

use oxc_ast::ast::{Class, ClassElement, Expression, ObjectPropertyKind, PropertyKey};
use oxc_span::GetSpan;
use tower_lsp::lsp_types::{DocumentSymbol, SymbolKind};
use vize_l0::String;
use vize_l0::line_index::LineIndex;

use crate::utils::js_text::literal_text;

pub(super) fn unwrapped<'a>(value: &'a Expression<'a>) -> &'a Expression<'a> {
    match value {
        Expression::TSAsExpression(value) => unwrapped(&value.expression),
        Expression::TSSatisfiesExpression(value) => unwrapped(&value.expression),
        Expression::TSNonNullExpression(value) => unwrapped(&value.expression),
        Expression::ParenthesizedExpression(value) => unwrapped(&value.expression),
        _ => value,
    }
}

/// A lone-surrogate string key is spelled into `legacy`.
fn name<'s>(key: &'s PropertyKey<'_>, legacy: &'s mut String) -> Option<&'s str> {
    match key {
        PropertyKey::StaticIdentifier(id) => Some(id.name.as_str()),
        PropertyKey::StringLiteral(value) | PropertyKey::StaticStringLiteral(value) => {
            Some(literal_text(value, legacy))
        }
        _ => None,
    }
}

pub(super) fn object_children(
    value: &Expression<'_>,
    index: &LineIndex<'_>,
    base: usize,
) -> Vec<DocumentSymbol> {
    let Expression::ObjectExpression(object) = unwrapped(value) else {
        return Vec::new();
    };
    object
        .properties
        .iter()
        .filter_map(|property| {
            let ObjectPropertyKind::ObjectProperty(property) = property else {
                return None;
            };
            if property.key.is_computed() {
                return None;
            }
            let mut legacy = String::default();
            let name = name(&property.key, &mut legacy)?;
            let value = unwrapped(&property.value);
            let kind = if property.method
                || matches!(
                    value,
                    Expression::ArrowFunctionExpression(_) | Expression::FunctionExpression(_)
                ) {
                SymbolKind::METHOD
            } else {
                SymbolKind::PROPERTY
            };
            Some(super::super::symbol(
                name,
                kind,
                index,
                base,
                property.span,
                property.key.span(),
                object_children(value, index, base),
            ))
        })
        .collect()
}

pub(super) fn class_children(
    class: &Class<'_>,
    index: &LineIndex<'_>,
    base: usize,
) -> Vec<DocumentSymbol> {
    class
        .body
        .body
        .iter()
        .filter_map(|member| {
            let (key, span, computed, kind) = match member {
                ClassElement::MethodDefinition(method) => (
                    &method.key,
                    method.span,
                    method.key.is_computed(),
                    SymbolKind::METHOD,
                ),
                ClassElement::PropertyDefinition(property) => (
                    &property.key,
                    property.span,
                    property.key.is_computed(),
                    SymbolKind::FIELD,
                ),
                ClassElement::AccessorProperty(property) => (
                    &property.key,
                    property.span,
                    property.key.is_computed(),
                    SymbolKind::PROPERTY,
                ),
                _ => return None,
            };
            if computed {
                return None;
            }
            let mut legacy = String::default();
            Some(super::super::symbol(
                name(key, &mut legacy)?,
                kind,
                index,
                base,
                span,
                key.span(),
                Vec::new(),
            ))
        })
        .collect()
}
