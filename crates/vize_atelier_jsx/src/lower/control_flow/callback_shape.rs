//! Reject callback shapes that cannot be represented by structural lists.

use oxc_ast::ast::{Expression, Statement};

/// `items.map(cb)` with JSX in a callback that is not a list body.
const MAP_CALLBACK_SHAPE: &str = "a `.map()` callback that renders JSX must be an expression body or a single `return`, with at most `(item, index)` parameters; move other statements out of the callback";

/// `renderList` runs only the returned JSX per item and passes `(item, index)`,
/// so a callback lowers to `v-for` only when that is all it does.
pub(super) fn map_callback_refusal(callback: &Expression<'_>) -> Option<&'static str> {
    const NON_SYNC: &str =
        "a JSX list requires a synchronous callback that returns elements directly";
    let (params, statements, expression) = match callback {
        Expression::ArrowFunctionExpression(arrow) => {
            if arrow.r#async {
                return Some(NON_SYNC);
            }
            (&arrow.params, &arrow.body.statements, arrow.expression)
        }
        Expression::FunctionExpression(func) => {
            if func.r#async || func.generator {
                return Some(NON_SYNC);
            }
            let Some(body) = &func.body else {
                return Some(MAP_CALLBACK_SHAPE);
            };
            (&func.params, &body.statements, false)
        }
        _ => return None,
    };
    // The alias is built from the binding pattern alone, without its initializer.
    if params.items.iter().any(|param| param.initializer.is_some()) {
        return Some("a JSX list cannot preserve default parameters on this `.map()` callback");
    }
    let single_return = match statements.as_slice() {
        [Statement::ExpressionStatement(_)] => expression,
        [Statement::ReturnStatement(_)] => !expression,
        _ => false,
    };
    (params.items.len() > 2 || params.rest.is_some() || !single_return)
        .then_some(MAP_CALLBACK_SHAPE)
}
