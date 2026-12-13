use oxc_ast::ast::{
    Argument, ArrayExpression, Expression, ObjectExpression, ObjectPropertyKind, PropertyKey,
    TSSignature, TSType,
};
use oxc_span::GetSpan;

use crate::macros::PropDefinition;
use vize_carton::{CompactString, FxHashMap, String};
use vize_relief::BindingType;

use super::super::ScriptParseResult;
use super::props_type::{
    runtime_ctor_type, runtime_prop_type_from_ts_type, runtime_value_prop_type,
};

pub fn extract_props_from_type(
    result: &mut ScriptParseResult,
    type_params: &oxc_allocator::Vec<'_, TSType<'_>>,
    source: &str,
) {
    for tp in type_params.iter() {
        let type_source = tp.span().source_text(source);
        for prop in result.types.extract_properties(type_source) {
            let declaration = type_prop_declaration(tp, prop.name.as_str())
                .or_else(|| result.local_type_property_declaration(tp, prop.name.as_str()));
            let definition = PropDefinition {
                name: prop.name.clone(),
                required: !prop.optional,
                prop_type: prop.prop_type,
                default_value: None,
            };
            if let Some((start, end)) = declaration {
                result
                    .macros
                    .add_prop_with_declaration(definition, start, end);
            } else {
                result.macros.add_prop(definition);
            }
            record_prop_binding(result, prop.name.as_str());
        }
    }
}

pub fn extract_props_from_runtime(
    result: &mut ScriptParseResult,
    arg: &Argument<'_>,
    source: &str,
) {
    match arg {
        Argument::ArrayExpression(arr) => extract_props_from_array(result, arr),

        Argument::ObjectExpression(obj) => {
            extract_props_from_object(result, obj, source);
        }

        Argument::TSAsExpression(ts_as) => {
            extract_props_from_runtime_expression(result, &ts_as.expression, source);
        }
        Argument::TSSatisfiesExpression(ts_satisfies) => {
            extract_props_from_runtime_expression(result, &ts_satisfies.expression, source);
        }
        Argument::TSNonNullExpression(ts_non_null) => {
            extract_props_from_runtime_expression(result, &ts_non_null.expression, source);
        }
        Argument::ParenthesizedExpression(paren) => {
            extract_props_from_runtime_expression(result, &paren.expression, source);
        }

        _ => {}
    }
}

fn extract_props_from_runtime_expression(
    result: &mut ScriptParseResult,
    expr: &Expression<'_>,
    source: &str,
) {
    match expr {
        Expression::ArrayExpression(arr) => extract_props_from_array(result, arr),
        Expression::ObjectExpression(obj) => extract_props_from_object(result, obj, source),
        Expression::TSAsExpression(ts_as) => {
            extract_props_from_runtime_expression(result, &ts_as.expression, source);
        }
        Expression::TSSatisfiesExpression(ts_satisfies) => {
            extract_props_from_runtime_expression(result, &ts_satisfies.expression, source);
        }
        Expression::TSNonNullExpression(ts_non_null) => {
            extract_props_from_runtime_expression(result, &ts_non_null.expression, source);
        }
        Expression::ParenthesizedExpression(paren) => {
            extract_props_from_runtime_expression(result, &paren.expression, source);
        }
        _ => {}
    }
}

fn extract_props_from_array(result: &mut ScriptParseResult, arr: &ArrayExpression<'_>) {
    for elem in arr.elements.iter() {
        let Some((name, start, end)) = static_array_element(elem) else {
            continue;
        };
        result.macros.add_prop_with_declaration(
            PropDefinition {
                name: CompactString::new(name),
                required: false,
                prop_type: None,
                default_value: None,
            },
            start,
            end,
        );
        record_prop_binding(result, name);
    }
}

/// A string, or a template literal with no expressions. The span is that element.
fn static_array_element<'a>(
    element: &'a oxc_ast::ast::ArrayExpressionElement<'a>,
) -> Option<(&'a str, u32, u32)> {
    let expression = element.as_expression()?.get_inner_expression();
    match expression {
        Expression::StringLiteral(literal) => {
            Some((literal.value.as_str(), literal.span.start, literal.span.end))
        }
        Expression::TemplateLiteral(template) => {
            let name = template.single_quasi()?;
            let span = template.span();
            Some((name.as_str(), span.start, span.end))
        }
        _ => None,
    }
}

fn extract_props_from_object(
    result: &mut ScriptParseResult,
    obj: &ObjectExpression<'_>,
    source: &str,
) {
    let mut writers = PropWriters::default();
    for (index, prop) in obj.properties.iter().enumerate() {
        writers.record(result, prop, index);
    }
    for (index, prop) in obj.properties.iter().enumerate() {
        match prop {
            ObjectPropertyKind::ObjectProperty(p) => {
                let Some(name) = runtime_object_property_name(&p.key) else {
                    continue;
                };
                let prop_type =
                    extract_runtime_prop_type(&p.value, source, &mut result.reads_prop_values)
                        .filter(|ty| ty.as_str() != "any" || writers.is_final(name, index, 0));
                add_runtime_prop_with_declaration(
                    result,
                    PropDefinition {
                        name: CompactString::new(name),
                        required: detect_required_prop(&p.value),
                        prop_type,
                        default_value: extract_runtime_prop_default(&p.value, source),
                    },
                    p.span.start,
                    p.span.end,
                );
            }
            ObjectPropertyKind::SpreadProperty(spread) => {
                let Expression::Identifier(identifier) = &spread.argument else {
                    continue;
                };
                let Some(literal) = result.runtime_object_literals.get(identifier.name.as_str())
                else {
                    continue;
                };
                result.reads_prop_values |= literal.reads_prop_values;
                let unknown = literal.last_unknown_writer.unwrap_or_default();
                let mut props = literal.props.clone();
                for (offset, prop) in props.iter_mut().enumerate() {
                    if prop.prop_type.as_deref() == Some("any")
                        && (offset < unknown || !writers.is_final(&prop.name, index, offset))
                    {
                        prop.prop_type = None;
                    }
                }
                for prop in props {
                    add_runtime_prop(result, prop);
                }
            }
        }
    }
}

// Only the final writer can prove a null constructor. A dynamic key or
// opaque spread can replace any earlier key, but not a later declaration.
#[derive(Default)]
struct PropWriters {
    // Outer property index and offset within a recorded spread.
    last: FxHashMap<CompactString, (usize, usize)>,
    last_unknown: usize,
}

impl PropWriters {
    fn is_final(&self, name: &str, index: usize, offset: usize) -> bool {
        index >= self.last_unknown && self.last.get(name) == Some(&(index, offset))
    }

    fn record(&mut self, result: &ScriptParseResult, prop: &ObjectPropertyKind<'_>, index: usize) {
        match prop {
            ObjectPropertyKind::ObjectProperty(p) => {
                if let Some(name) = runtime_object_property_name(&p.key) {
                    self.last.insert(CompactString::new(name), (index, 0));
                } else {
                    self.last_unknown = index;
                }
            }
            ObjectPropertyKind::SpreadProperty(spread) => {
                match spread.argument.get_inner_expression() {
                    Expression::ObjectExpression(obj) => {
                        for nested in &obj.properties {
                            self.record(result, nested, index);
                        }
                    }
                    Expression::Identifier(id) => {
                        let Some(literal) = result.runtime_object_literals.get(id.name.as_str())
                        else {
                            self.last_unknown = index;
                            return;
                        };
                        if literal.last_unknown_writer.is_some() {
                            self.last_unknown = index;
                        }
                        for (offset, prop) in literal.props.iter().enumerate() {
                            self.last.insert(prop.name.clone(), (index, offset));
                        }
                    }
                    _ => self.last_unknown = index,
                }
            }
        }
    }
}

/// Locate an inline type-literal prop at its written name and cover the rest of
/// its property signature. Referenced types do not declare a name inside the
/// `defineProps` call, so callers fall back to the macro span for those forms.
fn type_prop_declaration(type_param: &TSType<'_>, name: &str) -> Option<(u32, u32)> {
    let TSType::TSTypeLiteral(literal) = type_param else {
        return None;
    };
    literal.members.iter().find_map(|member| {
        let (key, end) = match member {
            TSSignature::TSPropertySignature(property) => (&property.key, property.span.end),
            TSSignature::TSMethodSignature(method) => (&method.key, method.span.end),
            _ => return None,
        };
        (runtime_object_property_name(key) == Some(name)).then(|| (key.span().start, end))
    })
}

fn add_runtime_prop(result: &mut ScriptParseResult, prop: PropDefinition) {
    record_prop_binding(result, prop.name.as_str());
    result.macros.add_prop(prop);
}

fn add_runtime_prop_with_declaration(
    result: &mut ScriptParseResult,
    prop: PropDefinition,
    start: u32,
    end: u32,
) {
    record_prop_binding(result, prop.name.as_str());
    result.macros.add_prop_with_declaration(prop, start, end);
}

pub(super) fn runtime_object_property_name<'a>(key: &'a PropertyKey<'a>) -> Option<&'a str> {
    match key {
        PropertyKey::StaticIdentifier(id) => Some(id.name.as_str()),
        PropertyKey::StringLiteral(s) => Some(s.value.as_str()),
        PropertyKey::TemplateLiteral(template) => {
            template.single_quasi().map(|value| value.as_str())
        }
        _ => None,
    }
}

fn record_prop_binding(result: &mut ScriptParseResult, name: &str) {
    // Props are implicit template bindings. An authored setup declaration of
    // the same name owns the lexical binding regardless of declaration order.
    // Explicit props destructuring records its local aliases separately.
    if !result.bindings.contains(name) {
        result.bindings.add(name, BindingType::Props);
    }
}

/// `reads_value` is set when the type names a constructor value, the only
/// shape whose binding scope is checked once the whole script is known.
pub(in crate::script_parser) fn extract_runtime_prop_type(
    value: &Expression<'_>,
    source: &str,
    reads_value: &mut bool,
) -> Option<CompactString> {
    match value {
        // Vue's InferPropType treats a lone null constructor as any. Keep
        // array members on their separate null-union path below (#14812).
        Expression::NullLiteral(_) => Some(CompactString::new("any")),
        Expression::Identifier(id) => runtime_ctor_type(id.name.as_str())
            .map(CompactString::new)
            .or_else(|| runtime_value_prop_type(value, reads_value)),
        Expression::StaticMemberExpression(_) => runtime_value_prop_type(value, reads_value),
        Expression::ArrayExpression(arr) => {
            let mut union = String::default();
            let mut has_type = false;
            for elem in arr.elements.iter() {
                let Some(prop_type) =
                    extract_runtime_prop_type_from_array_element(elem, source, reads_value)
                else {
                    continue;
                };
                if has_type {
                    union.push_str(" | ");
                }
                if arr.elements.len() > 1 && prop_type.contains("=>") {
                    union.push('(');
                    union.push_str(prop_type.as_str());
                    union.push(')');
                } else {
                    union.push_str(prop_type.as_str());
                }
                has_type = true;
            }
            has_type.then(|| CompactString::new(union.as_str()))
        }
        Expression::ObjectExpression(obj) => {
            // A later spread may supply only a default. Keep concrete types,
            // but don't infer any from a null that may have been overridden.
            let mut may_override = false;
            for property in obj.properties.iter().rev() {
                let ObjectPropertyKind::ObjectProperty(prop) = property else {
                    may_override = true;
                    continue;
                };
                let name = runtime_object_property_name(&prop.key);
                if name == Some("type") {
                    return extract_runtime_prop_type(&prop.value, source, reads_value)
                        .filter(|ty| !may_override || ty.as_str() != "any");
                }
                may_override |= prop.computed && name.is_none();
            }
            None
        }
        Expression::TSAsExpression(ts_as) => {
            runtime_prop_type_from_ts_type(&ts_as.type_annotation, source)
                .or_else(|| extract_runtime_prop_type(&ts_as.expression, source, reads_value))
        }
        Expression::TSSatisfiesExpression(ts_satisfies) => {
            runtime_prop_type_from_ts_type(&ts_satisfies.type_annotation, source).or_else(|| {
                extract_runtime_prop_type(&ts_satisfies.expression, source, reads_value)
            })
        }
        Expression::TSNonNullExpression(ts_non_null) => {
            extract_runtime_prop_type(&ts_non_null.expression, source, reads_value)
        }
        Expression::ParenthesizedExpression(paren) => {
            extract_runtime_prop_type(&paren.expression, source, reads_value)
        }
        _ => None,
    }
}

fn extract_runtime_prop_type_from_array_element(
    value: &oxc_ast::ast::ArrayExpressionElement<'_>,
    source: &str,
    reads_value: &mut bool,
) -> Option<CompactString> {
    match value {
        oxc_ast::ast::ArrayExpressionElement::Identifier(id) => runtime_ctor_type(id.name.as_str())
            .map(CompactString::new)
            .or_else(|| {
                value
                    .as_expression()
                    .and_then(|value| runtime_value_prop_type(value, reads_value))
            }),
        oxc_ast::ast::ArrayExpressionElement::StaticMemberExpression(_) => value
            .as_expression()
            .and_then(|value| runtime_value_prop_type(value, reads_value)),
        oxc_ast::ast::ArrayExpressionElement::StringLiteral(_) => {
            Some(CompactString::new("string"))
        }
        oxc_ast::ast::ArrayExpressionElement::NumericLiteral(_) => {
            Some(CompactString::new("number"))
        }
        oxc_ast::ast::ArrayExpressionElement::BooleanLiteral(_) => {
            Some(CompactString::new("boolean"))
        }
        // Vue accepts `null` beside the constructors of a type array and
        // infers it as a member of the union: `[String, null]` is
        // `string | null`. A lone `type: null` instead means `any`.
        oxc_ast::ast::ArrayExpressionElement::NullLiteral(_) => Some(CompactString::new("null")),
        oxc_ast::ast::ArrayExpressionElement::ObjectExpression(_) => {
            Some(CompactString::new("Record<string, unknown>"))
        }
        oxc_ast::ast::ArrayExpressionElement::ArrayExpression(_) => {
            Some(CompactString::new("unknown[]"))
        }
        oxc_ast::ast::ArrayExpressionElement::TSAsExpression(ts_as) => {
            runtime_prop_type_from_ts_type(&ts_as.type_annotation, source)
                .or_else(|| extract_runtime_prop_type(&ts_as.expression, source, reads_value))
        }
        oxc_ast::ast::ArrayExpressionElement::TSSatisfiesExpression(ts_satisfies) => {
            runtime_prop_type_from_ts_type(&ts_satisfies.type_annotation, source).or_else(|| {
                extract_runtime_prop_type(&ts_satisfies.expression, source, reads_value)
            })
        }
        oxc_ast::ast::ArrayExpressionElement::TSNonNullExpression(ts_non_null) => {
            extract_runtime_prop_type(&ts_non_null.expression, source, reads_value)
        }
        oxc_ast::ast::ArrayExpressionElement::ParenthesizedExpression(paren) => {
            match paren.expression.without_parentheses() {
                Expression::NullLiteral(_) => Some(CompactString::new("null")),
                inner => extract_runtime_prop_type(inner, source, reads_value),
            }
        }
        _ => None,
    }
}

pub(in crate::script_parser) fn extract_runtime_prop_default(
    value: &Expression<'_>,
    source: &str,
) -> Option<CompactString> {
    let Expression::ObjectExpression(obj) = value else {
        return None;
    };

    obj.properties.iter().find_map(|prop| {
        let ObjectPropertyKind::ObjectProperty(prop) = prop else {
            return None;
        };
        if runtime_object_property_name(&prop.key) != Some("default") {
            return None;
        }

        source
            .get(prop.value.span().start as usize..prop.value.span().end as usize)
            .map(CompactString::new)
    })
}

/// Detect if a prop has required: true
pub(in crate::script_parser) fn detect_required_prop(value: &Expression<'_>) -> bool {
    if let Expression::ObjectExpression(obj) = value {
        for prop in obj.properties.iter() {
            if let ObjectPropertyKind::ObjectProperty(p) = prop
                && runtime_object_property_name(&p.key) == Some("required")
                && let Some(required) = crate::script_parser::literal_boolean_type(&p.value)
            {
                return required;
            }
        }
    }
    false
}
