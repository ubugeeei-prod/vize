//! Classify repeated native leaves and custom component key ownership.

use crate::markup::{MarkupBindingKind, MarkupElement};
use vize_ast::{ElementNode, ExpressionNode, PropNode};
use vize_shared_lib::is_platform_tag;

pub(in crate::rules::vue) fn markup_element_is_custom_component(
    element: &MarkupElement<'_>,
) -> bool {
    if element.is_component() || !is_platform_tag(element.tag()) || element.has_directive("is") {
        return true;
    }
    let mut dynamic = false;
    element.walk_bindings(&mut |binding| {
        dynamic |= matches!(
            binding.kind(),
            MarkupBindingKind::Attribute | MarkupBindingKind::Bind
        ) && binding.is_unqualified_arg_exact("is");
    });
    dynamic
}

pub(in crate::rules::vue) fn relief_element_is_custom_component(element: &ElementNode<'_>) -> bool {
    !is_platform_tag(element.tag)
        || element.props.iter().any(|prop| match prop {
            PropNode::Attribute(attribute) => attribute.name == "is",
            PropNode::Directive(directive) => directive.name == "is"
                || (directive.name == "bind"
                    && matches!(directive.arg.as_ref(), Some(ExpressionNode::Simple(arg)) if arg.content == "is")),
        })
}
