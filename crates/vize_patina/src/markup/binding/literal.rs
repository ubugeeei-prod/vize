use super::MarkupBinding;
use crate::rules::a11y::helpers::string_literal_value;

impl<'a> MarkupBinding<'a> {
    /// A written or expression-valued string literal, without changing
    /// `static_value`'s distinction between attributes and dynamic bindings.
    pub fn literal_string_value(&self) -> Option<&'a str> {
        if let Some(value) = self.static_value() {
            return Some(value);
        }
        self.expression().and_then(string_literal_value)
    }
}
