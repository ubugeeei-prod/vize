//! Last-authored slots selection, decided before minting prop attachments.

use super::slots::V_SLOTS;
use oxc_ast::ast::{
    Expression, JSXAttribute, JSXAttributeItem, JSXAttributeName, JSXAttributeValue,
};
use vize_l2::op::{ComponentChildren, render_expr::contains_typescript};

pub(super) struct SlotPolicy<'e, 'x> {
    active: bool,
    selected: Option<&'e JSXAttribute<'x>>,
    ignored: bool,
    retained: Option<&'e Expression<'x>>,
}

impl<'e, 'x> SlotPolicy<'e, 'x> {
    pub(super) fn new(
        items: &'e [JSXAttributeItem<'x>],
        children: Option<ComponentChildren>,
    ) -> Self {
        if children.is_none() {
            return Self {
                active: false,
                selected: None,
                ignored: false,
                retained: None,
            };
        }
        let selected = items
            .iter()
            .filter_map(|item| match item {
                JSXAttributeItem::Attribute(attribute) if is_slots(attribute) => {
                    Some(attribute.as_ref())
                }
                _ => None,
            })
            .last();
        let active = children.is_some();
        let ignored = children == Some(ComponentChildren::Array);
        let retained = selected
            .and_then(|attribute| match &attribute.value {
                Some(JSXAttributeValue::ExpressionContainer(container)) => {
                    container.expression.as_expression()
                }
                _ => None,
            })
            .filter(|expression| {
                active
                    && !ignored
                    && matches!(
                        expression.get_inner_expression(),
                        Expression::ObjectExpression(_)
                    )
                    && !contains_typescript(expression)
            });
        Self {
            active,
            selected,
            ignored,
            retained,
        }
    }

    pub(super) fn has_value(&self) -> bool {
        self.active
            && self
                .selected
                .is_some_and(|attribute| attribute.value.is_some())
    }

    pub(super) fn retained(&self) -> Option<&'e Expression<'x>> {
        self.retained
    }

    pub(super) fn skip(&self, attribute: &JSXAttribute<'_>) -> bool {
        self.active
            && is_slots(attribute)
            && (self.ignored
                || self.retained.is_some()
                || attribute.value.is_none()
                || !self
                    .selected
                    .is_some_and(|selected| core::ptr::eq(selected, attribute)))
    }
}

fn is_slots(attribute: &JSXAttribute<'_>) -> bool {
    matches!(&attribute.name, JSXAttributeName::Identifier(name) if V_SLOTS.contains(&name.name.as_str()))
}
