//! Model-name facts collected inside the existing top-level statement pass.

use oxc_ast::ast::Expression;
use oxc_span::Span;
use vize_carton::{FxHashSet, String};

pub(crate) struct DuplicateModelName {
    pub(crate) name: String,
    pub(crate) span: Span,
}

/// The common single-model case stores one borrowed atom without allocating.
/// Names remain borrowed until the existing program pass finishes; only an
/// actual duplicate needs an owned name in the returned diagnostic facts.
#[derive(Default)]
pub(super) struct ModelNames<'p> {
    first: Option<&'p str>,
    others: FxHashSet<&'p str>,
    duplicate: Option<DuplicateModelName>,
}

impl<'p> ModelNames<'p> {
    /// `macro_name` comes from the existing macro extractor, which already
    /// enforces the non-optional direct callee and parentheses-only boundary.
    pub(super) fn observe(&mut self, macro_name: &str, expression: &'p Expression<'_>) {
        if macro_name != "defineModel" || self.duplicate.is_some() {
            return;
        }
        let Expression::CallExpression(call) = expression.get_inner_expression() else {
            return;
        };
        // Unlike a withDefaults inner call, Vue unwraps TypeScript expressions
        // around a model's first argument before identifying a static name.
        let name = match call
            .arguments
            .first()
            .and_then(|argument| argument.as_expression())
            .map(Expression::get_inner_expression)
        {
            Some(Expression::StringLiteral(literal)) => literal.value.as_str(),
            Some(Expression::TemplateLiteral(template)) if template.expressions.is_empty() => {
                template
                    .quasis
                    .first()
                    .and_then(|quasi| quasi.value.cooked.as_ref())
                    .map_or("modelValue", |value| value.as_str())
            }
            _ => "modelValue",
        };
        let Some(first) = self.first else {
            self.first = Some(name);
            return;
        };
        if name == first || !self.others.insert(name) {
            self.duplicate = Some(DuplicateModelName {
                name: String::from(name),
                span: call.span,
            });
        }
    }

    pub(super) fn finish(self) -> Option<DuplicateModelName> {
        self.duplicate
    }
}
