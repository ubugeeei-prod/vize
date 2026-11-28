mod signature;
#[cfg(test)]
mod tests;
mod typed;

pub(super) use signature::{extract_runtime_emit_signature, extract_runtime_emit_type_annotations};
pub use typed::extract_emits_from_type;

use oxc_ast::ast::{
    Argument, BindingPattern, Expression, FormalParameters, ObjectPropertyKind, PropertyKey,
};
use oxc_span::{GetSpan, Span};

use crate::js_str::JsText;
use crate::macros::EmitDefinition;
use vize_carton::{CompactString, String};

use super::super::ScriptParseResult;
use super::runtime_objects::{
    collect_runtime_object_expression, has_runtime_type_assertion, is_const_type_assertion,
};

/// Extract emits from runtime arguments (array)
pub fn extract_emits_from_runtime(
    result: &mut ScriptParseResult,
    arg: &Argument<'_>,
    source: &str,
) {
    if let Some(expression) = arg.as_expression() {
        extract_emits_from_runtime_expression(result, expression, source);
    }
}

fn extract_emits_from_runtime_expression(
    result: &mut ScriptParseResult,
    expr: &Expression<'_>,
    source: &str,
) {
    let annotations = extract_runtime_emit_type_annotations(expr, source);
    match expr.get_inner_expression() {
        Expression::ArrayExpression(arr) => {
            let start = result.macros.emits().len();
            extract_emits_from_array(result, arr);
            let names = result
                .macros
                .emits()
                .iter()
                .skip(start)
                .map(|emit| emit.name.clone())
                .collect::<Vec<_>>();
            for name in names {
                for annotation in &annotations {
                    result
                        .macros
                        .add_emit_validator_type_annotation(&name, annotation.clone());
                }
            }
        }
        Expression::ObjectExpression(obj) => extract_emits_from_object(
            result,
            obj,
            source,
            &annotations,
            has_runtime_type_assertion(expr),
        ),
        Expression::Identifier(_) => {
            if let Some(literal) = collect_runtime_object_expression(result, expr, source) {
                apply_runtime_literal(result, literal, &[], false);
            }
        }
        _ => {}
    }
}

fn extract_emits_from_array(
    result: &mut ScriptParseResult,
    arr: &oxc_ast::ast::ArrayExpression<'_>,
) {
    for elem in arr.elements.iter() {
        if let oxc_ast::ast::ArrayExpressionElement::StringLiteral(s) = elem {
            result.macros.add_emit_with_declaration(
                EmitDefinition {
                    name: crate::js_str::string_literal_value(s),
                    payload_type: None,
                },
                s.span.start,
                s.span.end,
            );
        }
    }
}

fn extract_emits_from_object(
    result: &mut ScriptParseResult,
    obj: &oxc_ast::ast::ObjectExpression<'_>,
    source: &str,
    inherited_annotations: &[CompactString],
    asserted: bool,
) {
    for prop in obj.properties.iter() {
        match prop {
            ObjectPropertyKind::ObjectProperty(prop) => {
                let (name, span) = match &prop.key {
                    PropertyKey::StaticIdentifier(id) => {
                        (JsText::Borrowed(id.name.as_str()), id.span)
                    }
                    PropertyKey::StringLiteral(s) | PropertyKey::StaticStringLiteral(s) => {
                        (JsText::of(s), s.span)
                    }
                    _ => continue,
                };
                let name = name.as_str();

                result.macros.add_emit_with_declaration(
                    EmitDefinition {
                        name: CompactString::new(name),
                        payload_type: (!asserted)
                            .then(|| extract_runtime_emit_payload_type(&prop.value, source))
                            .flatten(),
                    },
                    span.start,
                    span.end,
                );
                for annotation in inherited_annotations {
                    result
                        .macros
                        .add_emit_validator_type_annotation(name, annotation.clone());
                }
                if prop.kind == oxc_ast::ast::PropertyKind::Init
                    && let Some(signature) = extract_runtime_emit_signature(&prop.value, source)
                {
                    result.macros.add_emit_validator_signature(name, signature);
                }
                if prop.kind == oxc_ast::ast::PropertyKind::Init {
                    for annotation in extract_runtime_emit_type_annotations(&prop.value, source) {
                        result
                            .macros
                            .add_emit_validator_type_annotation(name, annotation);
                    }
                }
            }
            ObjectPropertyKind::SpreadProperty(spread) => {
                let Some(literal) =
                    collect_runtime_object_expression(result, &spread.argument, source)
                else {
                    continue;
                };
                apply_runtime_literal(result, literal, inherited_annotations, asserted);
            }
        }
    }
}

fn apply_runtime_literal(
    result: &mut ScriptParseResult,
    literal: super::super::RuntimeObjectLiteral,
    inherited_annotations: &[CompactString],
    asserted: bool,
) {
    for mut emit in literal.emits {
        if asserted {
            emit.payload_type = None;
        }
        for annotation in inherited_annotations {
            result
                .macros
                .add_emit_validator_type_annotation(&emit.name, annotation.clone());
        }
        result.macros.add_emit(emit);
    }
    for (name, signatures) in literal.emit_validator_signatures {
        for signature in signatures {
            result.macros.add_emit_validator_signature(&name, signature);
        }
    }
    for (name, annotations) in literal.emit_validator_type_annotations {
        for annotation in annotations {
            result
                .macros
                .add_emit_validator_type_annotation(&name, annotation);
        }
    }
}

pub(in crate::script_parser) fn extract_runtime_emit_payload_type(
    value: &Expression<'_>,
    source: &str,
) -> Option<CompactString> {
    match value {
        Expression::ArrowFunctionExpression(func) if func.type_parameters.is_none() => {
            extract_emit_payload_tuple(&func.params, source, 0)
        }
        Expression::FunctionExpression(func)
            if func.type_parameters.is_none() && func.this_param.is_none() =>
        {
            extract_emit_payload_tuple(&func.params, source, 0)
        }
        // Casts can override the underlying callable type. Retain their authored
        // annotations separately instead of inferring an effective payload.
        Expression::TSAsExpression(wrapper)
            if is_const_type_assertion(&wrapper.type_annotation) =>
        {
            extract_runtime_emit_payload_type(&wrapper.expression, source)
        }
        Expression::TSTypeAssertion(wrapper)
            if is_const_type_assertion(&wrapper.type_annotation) =>
        {
            extract_runtime_emit_payload_type(&wrapper.expression, source)
        }
        Expression::TSAsExpression(_) | Expression::TSTypeAssertion(_) => None,
        Expression::TSSatisfiesExpression(ts_satisfies) => {
            extract_runtime_emit_payload_type(&ts_satisfies.expression, source)
        }
        Expression::TSNonNullExpression(ts_non_null) => {
            extract_runtime_emit_payload_type(&ts_non_null.expression, source)
        }
        Expression::ParenthesizedExpression(paren) => {
            extract_runtime_emit_payload_type(&paren.expression, source)
        }
        _ => None,
    }
}

fn extract_emit_payload_tuple(
    params: &FormalParameters<'_>,
    source: &str,
    skip: usize,
) -> Option<CompactString> {
    let mut payload = String::from("[");
    let mut first = true;

    for param in params.items.iter().skip(skip) {
        let type_annotation = param.type_annotation.as_ref()?;
        let ty = type_annotation_source(source, type_annotation.type_annotation.span())?;

        if !first {
            payload.push_str(", ");
        }
        first = false;

        if let BindingPattern::BindingIdentifier(identifier) = &param.pattern {
            payload.push_str(identifier.name.as_str());
            if param.optional || param.initializer.is_some() {
                payload.push('?');
            }
            payload.push_str(": ");
        } else if param.optional || param.initializer.is_some() {
            // Optional destructured parameters cannot become a labeled tuple
            // without inventing a parameter name.
            return None;
        }
        payload.push_str(ty);
    }

    if let Some(rest) = params.rest.as_ref() {
        let type_annotation = rest.type_annotation.as_ref()?;
        let ty = type_annotation_source(source, type_annotation.type_annotation.span())?;

        if !first {
            payload.push_str(", ");
        }

        if let BindingPattern::BindingIdentifier(identifier) = &rest.rest.argument {
            payload.push_str("...");
            payload.push_str(identifier.name.as_str());
            payload.push_str(": ");
        } else {
            payload.push_str("...");
        }
        payload.push_str(ty);
    }

    payload.push(']');
    Some(CompactString::new(payload.as_str()))
}

fn type_annotation_source(source: &str, span: Span) -> Option<&str> {
    let ty = source.get(span.start as usize..span.end as usize)?;
    (!ty.is_empty()).then_some(ty)
}
