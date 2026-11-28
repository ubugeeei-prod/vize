//! Arrow functions: parameters open a scope over a block of statements, or
//! over one expression read as the expression statement it once parsed as.

use oxc_ast::ast::ArrowFunctionExpression;
use vize_carton::{FxHashMap, String};

use super::{collect_from_expression, collect_from_parameters, collect_from_statement};

pub(super) fn collect<'a>(
    arrow: &ArrowFunctionExpression<'a>,
    source: &str,
    local_to_key: &FxHashMap<&str, &str>,
    local_bindings: &FxHashMap<String, bool>,
    rewrites: &mut Vec<(usize, usize, String)>,
) {
    // Create new scope for arrow function
    let mut inner_bindings = local_bindings.clone();
    collect_from_parameters(
        &arrow.params,
        source,
        local_to_key,
        &mut inner_bindings,
        rewrites,
    );
    match arrow.body.as_function_body() {
        Some(body) => {
            for stmt in body.statements.iter() {
                collect_from_statement(stmt, source, local_to_key, &mut inner_bindings, rewrites);
            }
        }
        None => {
            if let Some(expression) = arrow.get_expression() {
                collect_from_expression(
                    expression,
                    source,
                    local_to_key,
                    &inner_bindings,
                    rewrites,
                );
            }
        }
    }
}
