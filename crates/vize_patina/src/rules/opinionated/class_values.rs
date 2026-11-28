use oxc_ast::ast::{Expression, ObjectPropertyKind, PropertyKey, TemplateElement};
use oxc_span::{GetSpan, Span};
use oxc_syntax::operator::BinaryOperator;

#[derive(Clone, Copy)]
pub(crate) struct StaticClassPart<'a> {
    pub(crate) text: &'a str,
    pub(crate) span: Span,
    pub(crate) unconditional: bool,
    pub(crate) shared_group: Option<Span>,
}

/// Collect every statically spelled class name that can contribute to a
/// dynamic class binding. Conditional branches are included because the
/// duplicate-class rule checks each possible rendered branch.
pub(crate) fn possible_static_parts<'a>(
    expression: &'a Expression<'a>,
    parts: &mut Vec<StaticClassPart<'a>>,
) {
    collect_possible_static_parts(expression, true, None, parts);
}

fn collect_possible_static_parts<'a>(
    expression: &'a Expression<'a>,
    unconditional: bool,
    shared_group: Option<Span>,
    parts: &mut Vec<StaticClassPart<'a>>,
) {
    match expression.get_inner_expression() {
        Expression::StringLiteral(literal) => parts.push(StaticClassPart {
            text: crate::string_literal::text(literal),
            span: literal.span,
            unconditional,
            shared_group,
        }),
        Expression::TemplateLiteral(template) => {
            let group = Some(template.span());
            for (index, quasi) in template.quasis.iter().enumerate() {
                let text = template_element_text(quasi);
                if let Some(text) = complete_template_segment(
                    text,
                    index == 0 || starts_with_ascii_whitespace(text),
                    index == template.expressions.len() || ends_with_ascii_whitespace(text),
                ) {
                    parts.push(StaticClassPart {
                        text,
                        span: quasi.span,
                        unconditional,
                        shared_group: group,
                    });
                }
            }
            for (index, ((left, expression), right)) in template
                .quasis
                .iter()
                .zip(&template.expressions)
                .zip(template.quasis.iter().skip(1))
                .enumerate()
            {
                let left = template_element_text(left);
                let right = template_element_text(right);
                let left_bounded =
                    (index == 0 && left.is_empty()) || ends_with_ascii_whitespace(left);
                let right_bounded = (index + 1 == template.quasis.len() - 1 && right.is_empty())
                    || starts_with_ascii_whitespace(right);
                if left_bounded && right_bounded {
                    collect_possible_static_parts(expression, unconditional, group, parts);
                }
            }
        }
        Expression::ArrayExpression(array) => {
            for element in &array.elements {
                if let Some(expression) = element.as_expression() {
                    collect_possible_static_parts(expression, unconditional, None, parts);
                }
            }
        }
        Expression::ObjectExpression(object) => {
            for entry in &object.properties {
                let ObjectPropertyKind::ObjectProperty(property) = entry else {
                    continue;
                };
                if let Some(mut part) =
                    static_property_key(&property.key, property.key.is_computed(), false)
                {
                    part.unconditional = false;
                    parts.push(part);
                }
            }
        }
        Expression::ConditionalExpression(conditional) => {
            collect_possible_static_parts(&conditional.consequent, false, None, parts);
            collect_possible_static_parts(&conditional.alternate, false, None, parts);
        }
        Expression::LogicalExpression(logical) => {
            collect_possible_static_parts(&logical.left, unconditional, None, parts);
            collect_possible_static_parts(&logical.right, false, None, parts);
        }
        Expression::BinaryExpression(binary) if binary.operator == BinaryOperator::Addition => {
            let group = Some(binary.span);
            collect_possible_static_parts(&binary.left, unconditional, group, parts);
            collect_possible_static_parts(&binary.right, unconditional, group, parts);
        }
        _ => {}
    }
}

/// Collect class fragments that are present regardless of runtime state and
/// can therefore move to a static `class` attribute, as
/// `vue/prefer-separate-static-class` finds them: a string literal, a whole
/// template quasi bounded by whitespace or the literal's ends (spanning its
/// `` ` ``, `${` and `}` delimiters, as ESTree does), array items, and object
/// keys set to `true`. A quasi such as `badge--` in `` `badge--${variant}` ``
/// is part of a dynamic class and is skipped whole.
pub(crate) fn unconditional_static_parts<'a>(
    expression: &'a Expression<'a>,
    parts: &mut Vec<StaticClassPart<'a>>,
) {
    match expression.get_inner_expression() {
        Expression::StringLiteral(literal) => parts.push(StaticClassPart {
            text: crate::string_literal::text(literal),
            span: literal.span,
            unconditional: true,
            shared_group: None,
        }),
        Expression::TemplateLiteral(template) if template.expressions.is_empty() => {
            if let Some(text) = template.single_quasi() {
                parts.push(StaticClassPart {
                    text: crate::string_literal::js_text(text),
                    span: template.span,
                    unconditional: true,
                    shared_group: None,
                });
            }
        }
        Expression::TemplateLiteral(template) => {
            let last = template.quasis.len().saturating_sub(1);
            for (index, quasi) in template.quasis.iter().enumerate() {
                let text = template_element_text(quasi);
                if text.trim().is_empty()
                    || (index != 0 && !starts_with_ascii_whitespace(text))
                    || (index != last && !ends_with_ascii_whitespace(text))
                {
                    continue;
                }
                let close = if index == last { 1 } else { 2 };
                parts.push(StaticClassPart {
                    text: text.trim(),
                    span: Span::new(quasi.span.start.saturating_sub(1), quasi.span.end + close),
                    unconditional: true,
                    shared_group: None,
                });
            }
        }
        Expression::ArrayExpression(array) => {
            for element in &array.elements {
                if let Some(expression) = element.as_expression() {
                    unconditional_static_parts(expression, parts);
                }
            }
        }
        Expression::ObjectExpression(object) => {
            for entry in &object.properties {
                let ObjectPropertyKind::ObjectProperty(property) = entry else {
                    continue;
                };
                let Expression::BooleanLiteral(value) = property.value.get_inner_expression()
                else {
                    continue;
                };
                if value.value
                    && let Some(mut part) =
                        static_property_key(&property.key, property.key.is_computed(), true)
                {
                    part.unconditional = true;
                    parts.push(part);
                }
            }
        }
        _ => {}
    }
}

fn template_element_text<'a>(element: &'a TemplateElement<'a>) -> &'a str {
    element.value.cooked.as_ref().map_or_else(
        || element.value.raw.as_str(),
        |value| crate::string_literal::js_text(*value),
    )
}

fn starts_with_ascii_whitespace(text: &str) -> bool {
    text.as_bytes()
        .first()
        .is_some_and(|byte| byte.is_ascii_whitespace())
}

fn ends_with_ascii_whitespace(text: &str) -> bool {
    text.as_bytes()
        .last()
        .is_some_and(|byte| byte.is_ascii_whitespace())
}

/// Return only the class tokens whose two boundaries are authored whitespace
/// (or the ends of the template literal). A fragment such as `badge--` in
/// `` `badge--${variant}` `` is not a class by itself and cannot be moved to a
/// static attribute or compared with another dynamic prefix.
fn complete_template_segment(text: &str, left_bounded: bool, right_bounded: bool) -> Option<&str> {
    let mut start = 0;
    let mut end = text.len();
    if !left_bounded {
        start = text
            .find(|character: char| character.is_ascii_whitespace())
            .map(|index| index + 1)?;
    }
    if !right_bounded {
        end = text.rfind(|character: char| character.is_ascii_whitespace())?;
    }
    if start >= end {
        return None;
    }
    let segment = text
        .get(start..end)?
        .trim_matches(|character: char| character.is_ascii_whitespace());
    (!segment.is_empty()).then_some(segment)
}

/// A key that names one class: an identifier, a string, or a computed string
/// literal (`['a']`). `computed_template` also admits `` [`a`] ``, which
/// `vue/prefer-separate-static-class` counts and `vue/no-duplicate-class-names`
/// does not.
fn static_property_key<'a>(
    key: &'a PropertyKey<'a>,
    computed: bool,
    computed_template: bool,
) -> Option<StaticClassPart<'a>> {
    let (text, span) = if computed {
        match key.as_expression()?.without_parentheses() {
            Expression::StringLiteral(literal) => {
                (crate::string_literal::text(literal), literal.span)
            }
            Expression::TemplateLiteral(template) if computed_template => (
                crate::string_literal::js_text(template.single_quasi()?),
                template.span,
            ),
            _ => return None,
        }
    } else {
        match key {
            PropertyKey::StaticIdentifier(identifier) => {
                (identifier.name.as_str(), identifier.span)
            }
            PropertyKey::StringLiteral(literal) | PropertyKey::StaticStringLiteral(literal) => {
                (crate::string_literal::text(literal), literal.span)
            }
            _ => return None,
        }
    };
    Some(StaticClassPart {
        text,
        span,
        unconditional: false,
        shared_group: None,
    })
}
