use super::{MarkupDocumentVisitor, MarkupElement, MarkupRule};
use crate::lent_walk::{self, LentNodes};
use oxc_ast::ast::{
    Expression, JSXAttributeItem, JSXAttributeValue, JSXElement, JSXExpressionContainer,
    JSXFragment, Program,
};

/// A JSX walk's callback. It is erased so that every rule and visitor shares
/// one compiled oxc walk: products lint JSX through L2, and only documents made
/// by [`MarkupDocument::from_jsx`](super::MarkupDocument::from_jsx) come here.
type ElementHook<'hook, 'a> = &'hook mut (dyn FnMut(MarkupElement<'a>) + 'hook);

/// Hands JSX elements and fragments to `enter` in source order.
struct Elements<'hook, 'a> {
    offset: u32,
    enter: ElementHook<'hook, 'a>,
    walk: Walk<'hook, 'a>,
}

/// What a walk does with an element after `enter`.
enum Walk<'hook, 'a> {
    /// Stays out of it; the markup recursion visits what it contains.
    Roots,
    /// Walks its contents, then hands it to `exit`.
    Tree { exit: ElementHook<'hook, 'a> },
}

impl<'a> Elements<'_, 'a> {
    #[inline]
    fn enter(&mut self, element: MarkupElement<'a>) -> bool {
        (self.enter)(element);
        matches!(self.walk, Walk::Tree { .. })
    }

    #[inline]
    fn leave(&mut self, element: MarkupElement<'a>) {
        if let Walk::Tree { exit } = &mut self.walk {
            exit(element);
        }
    }
}

impl<'a> LentNodes<'a> for Elements<'_, 'a> {
    #[inline]
    fn enter_jsx_element(&mut self, element: &'a JSXElement<'a>) -> bool {
        self.enter(MarkupElement::from_jsx_element(element, self.offset))
    }

    #[inline]
    fn leave_jsx_element(&mut self, element: &'a JSXElement<'a>) {
        self.leave(MarkupElement::from_jsx_element(element, self.offset));
    }

    #[inline]
    fn enter_jsx_fragment(&mut self, fragment: &'a JSXFragment<'a>) -> bool {
        self.enter(MarkupElement::from_jsx_fragment(fragment, self.offset))
    }

    #[inline]
    fn leave_jsx_fragment(&mut self, fragment: &'a JSXFragment<'a>) {
        self.leave(MarkupElement::from_jsx_fragment(fragment, self.offset));
    }
}

/// Every JSX element and fragment of `program`, with `exit` after its contents.
pub(super) fn walk_jsx_program<'a>(
    program: &'a Program<'a>,
    offset: u32,
    enter: &mut dyn FnMut(MarkupElement<'a>),
    exit: &mut dyn FnMut(MarkupElement<'a>),
) {
    let walk = Walk::Tree { exit };
    lent_walk::walk_program(
        &mut Elements {
            offset,
            enter,
            walk,
        },
        program,
    );
}

/// Walks to each outermost JSX element or fragment without walking into it.
fn roots<'hook, 'a>(offset: u32, enter: ElementHook<'hook, 'a>) -> Elements<'hook, 'a> {
    Elements {
        offset,
        enter,
        walk: Walk::Roots,
    }
}

/// Each outermost JSX element or fragment of `program`, in source order.
pub(super) fn walk_program_roots<'a>(
    program: &'a Program<'a>,
    offset: u32,
    visitor: &mut dyn FnMut(MarkupElement<'a>),
) {
    lent_walk::walk_program(&mut roots(offset, visitor), program);
}

pub(super) fn visit_expression_container_roots<'rule, 'ctx, 'mc, 'a, R: MarkupRule + ?Sized>(
    visitor: &mut MarkupDocumentVisitor<'rule, 'ctx, 'mc, 'a, R>,
    container: &'a JSXExpressionContainer<'a>,
    offset: u32,
) {
    walk_expression_container_roots(container, offset, &mut |element| {
        visitor.visit_element(element);
    });
}

pub(super) fn walk_expression_container_roots<'a>(
    container: &'a JSXExpressionContainer<'a>,
    offset: u32,
    visitor: &mut dyn FnMut(MarkupElement<'a>),
) {
    lent_walk::walk_jsx_expression_container(&mut roots(offset, visitor), container);
}

fn walk_expression_roots<'a>(
    expression: &'a Expression<'a>,
    offset: u32,
    visitor: &mut dyn FnMut(MarkupElement<'a>),
) {
    lent_walk::walk_expression(&mut roots(offset, visitor), expression);
}

fn walk_attribute_value_roots<'a>(
    value: &'a JSXAttributeValue<'a>,
    offset: u32,
    visitor: &mut dyn FnMut(MarkupElement<'a>),
) {
    match value {
        JSXAttributeValue::StringLiteral(_) => {}
        JSXAttributeValue::ExpressionContainer(container) => {
            walk_expression_container_roots(container, offset, visitor);
        }
        JSXAttributeValue::Element(element) => {
            visitor(MarkupElement::from_jsx_element(element, offset));
        }
        JSXAttributeValue::Fragment(fragment) => {
            visitor(MarkupElement::from_jsx_fragment(fragment, offset));
        }
    }
}

pub(super) fn visit_attribute_roots<'rule, 'ctx, 'mc, 'a, R: MarkupRule + ?Sized>(
    visitor: &mut MarkupDocumentVisitor<'rule, 'ctx, 'mc, 'a, R>,
    element: &'a JSXElement<'a>,
    offset: u32,
) {
    walk_attribute_roots(element, offset, &mut |element| {
        visitor.visit_element(element);
    });
}

fn walk_attribute_roots<'a>(
    element: &'a JSXElement<'a>,
    offset: u32,
    visitor: &mut dyn FnMut(MarkupElement<'a>),
) {
    for item in &element.opening_element.attributes {
        match item {
            JSXAttributeItem::Attribute(attribute) => {
                if let Some(value) = attribute.value.as_ref() {
                    walk_attribute_value_roots(value, offset, visitor);
                }
            }
            JSXAttributeItem::SpreadAttribute(spread) => {
                walk_expression_roots(&spread.argument, offset, visitor);
            }
        }
    }
}
