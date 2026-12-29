use oxc_allocator::Allocator;
use oxc_ast::ast::{BindingPattern, Expression};
use oxc_parser::Parser;
use oxc_span::SourceType;

/// A destructuring alias reads properties and binds names. A default or a
/// computed key would run during render, like a call in the template.
pub(crate) fn read_only_pattern(alias: &str) -> bool {
    let allocator = Allocator::new();
    let source = vize_carton::cstr!("({alias}\n) => 0");
    Parser::new(&allocator, source.as_str(), SourceType::ts())
        .parse_expression()
        .is_ok_and(|expression| {
            let Expression::ArrowFunctionExpression(arrow) = &expression else {
                return false;
            };
            arrow.span.start == 0
                && arrow.span.end as usize == source.len()
                && arrow.body.span.start as usize == source.len() - 1
                && arrow.params.rest.is_none()
                && matches!(arrow.params.items.as_slice(), [parameter]
                    if parameter.initializer.is_none()
                        && parameter.type_annotation.is_none()
                        && read_only_binding(&parameter.pattern))
        })
}

fn read_only_binding(pattern: &BindingPattern<'_>) -> bool {
    match pattern {
        BindingPattern::BindingIdentifier(_) => true,
        BindingPattern::ObjectPattern(object) => {
            object
                .properties
                .iter()
                .all(|property| !property.computed && read_only_binding(&property.value))
                && object
                    .rest
                    .as_ref()
                    .is_none_or(|rest| read_only_binding(&rest.argument))
        }
        BindingPattern::ArrayPattern(array) => {
            array
                .elements
                .iter()
                .all(|element| element.as_ref().is_none_or(read_only_binding))
                && array
                    .rest
                    .as_ref()
                    .is_none_or(|rest| read_only_binding(&rest.argument))
        }
        BindingPattern::AssignmentPattern(_) => false,
    }
}
