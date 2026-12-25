//! Queries over the defaults collected for a `defineProps` declaration.

use oxc_ast::ast::Expression;
use oxc_span::Span;

use super::SetupPropsDeclaration;

impl SetupPropsDeclaration<'_> {
    pub(crate) fn has_default(&self, name: &str) -> bool {
        self.defaults.iter().any(|default| default.name == name)
    }

    pub(crate) fn default_spans<'a>(
        &'a self,
        name: &'a str,
    ) -> impl Iterator<Item = (Span, usize)> + 'a {
        self.defaults
            .iter()
            .filter(move |default| default.name == name)
            .map(|default| (default.span, default.offset))
    }

    pub(crate) fn boolean_default_spans<'a>(
        &'a self,
        name: &'a str,
        allow_false: bool,
    ) -> impl Iterator<Item = (Span, usize)> + 'a {
        self.defaults
            .iter()
            .filter(move |default| default.name == name && (!allow_false || !default.false_literal))
            .map(|default| (default.span, default.offset))
    }
}

/// Parentheses do not change ESTree literal identity; TypeScript assertions do.
pub(crate) fn is_false_literal(mut expression: &Expression<'_>) -> bool {
    while let Expression::ParenthesizedExpression(parenthesized) = expression {
        expression = &parenthesized.expression;
    }
    matches!(expression, Expression::BooleanLiteral(literal) if !literal.value)
}
