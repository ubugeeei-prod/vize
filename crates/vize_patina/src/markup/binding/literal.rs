use super::{MarkupBinding, MarkupBindingInner};
use crate::rules::a11y::helpers::string_literal_value;
use oxc_ast::ast::{JSXAttributeValue, JSXExpression};

impl<'a> MarkupBinding<'a> {
    /// A written or expression-valued string literal, without changing
    /// `static_value`'s distinction between attributes and dynamic bindings.
    pub fn literal_string_value(&self) -> Option<&'a str> {
        if let Some(value) = self.static_value() {
            return Some(value);
        }
        if let MarkupBindingInner::Jsx { node, .. } = self.inner
            && let Some(JSXAttributeValue::ExpressionContainer(container)) = &node.value
            && let JSXExpression::StringLiteral(value) = &container.expression
        {
            return Some(crate::string_literal::text(value));
        }
        self.expression().and_then(string_literal_value)
    }
}
