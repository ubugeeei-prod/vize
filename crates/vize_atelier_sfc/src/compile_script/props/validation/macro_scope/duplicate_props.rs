//! Keep the props declaration single-valued before either codegen route
//! consumes ScriptSetupMacros (which retains just one defineProps call).

use oxc_ast::ast::{CallExpression, Expression, Program, Statement};

use super::super::block_location_for_span;
use crate::types::SfcError;

/// Only possible duplicates need another AST walk. Unicode escapes can spell
/// a macro identifier without its literal name occurring in the source.
pub(super) fn possible_duplicate(source: &str) -> bool {
    source.match_indices("defineProps").nth(1).is_some() || source.contains("\\u")
}

pub(super) fn validate(
    program: &Program<'_>,
    block_start: usize,
    sfc_source: &str,
) -> Result<(), SfcError> {
    let mut seen = false;
    for statement in &program.body {
        match statement {
            Statement::ExpressionStatement(statement) => {
                check(&statement.expression, &mut seen, block_start, sfc_source)?;
            }
            Statement::VariableDeclaration(declaration) => {
                for declarator in &declaration.declarations {
                    if let Some(init) = &declarator.init {
                        check(init, &mut seen, block_start, sfc_source)?;
                    }
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn props_call<'a, 'b>(mut expression: &'b Expression<'a>) -> Option<&'b CallExpression<'a>> {
    loop {
        let Expression::CallExpression(call) = expression.get_inner_expression() else {
            return None;
        };
        if call.optional {
            return None;
        }
        // Babel preserves TypeScript wrappers on a callee as runtime calls,
        // while ordinary parentheses still identify a compiler macro.
        let mut callee = &call.callee;
        while let Expression::ParenthesizedExpression(paren) = callee {
            callee = &paren.expression;
        }
        let Expression::Identifier(callee) = callee else {
            return None;
        };
        match callee.name.as_str() {
            "defineProps" => return Some(call),
            "withDefaults" => expression = call.arguments.first()?.as_expression()?,
            _ => return None,
        }
    }
}

fn check(
    expression: &Expression<'_>,
    seen: &mut bool,
    block_start: usize,
    sfc_source: &str,
) -> Result<(), SfcError> {
    let Some(call) = props_call(expression) else {
        return Ok(());
    };
    if !*seen {
        *seen = true;
        return Ok(());
    }
    Err(SfcError {
        message: "duplicate defineProps() call".into(),
        code: Some("SCRIPT_SETUP_DUPLICATE_DEFINE_PROPS".into()),
        loc: Some(block_location_for_span(
            sfc_source,
            block_start + call.span.start as usize,
            block_start + call.span.end as usize,
        )),
    })
}
