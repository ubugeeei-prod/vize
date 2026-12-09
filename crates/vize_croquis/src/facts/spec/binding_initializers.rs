//! Naive syntax specification for `BindingInitializers` (TS-34).
//! This independent test/spec parse never runs in the production fact producer.
use crate::facts::BindingInitializerFact;
use oxc_allocator::Allocator;
use oxc_ast::ast::{BindingPattern, Expression, Statement};
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_carton::CompactString;

/// Rules over a single setup Program's top-level declaration relation.
pub const RULES: [&str; 3] = [
    "Only a top-level variable declarator with one identifier binds an initializer row.",
    "An unwrapped non-optional call with an identifier callee contributes its authored spelling and call span.",
    "No alias, import, factory, reactivity, nested scope or destructuring inference is performed.",
];

/// Independently parse declarations; malformed Programs contribute no syntax proof.
pub fn evaluate(source: &str) -> Vec<(CompactString, BindingInitializerFact)> {
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, source, SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return Vec::new();
    }
    let mut rows = Vec::new();
    for statement in &parsed.program.body {
        let Statement::VariableDeclaration(declaration) = statement else {
            continue;
        };
        for binding in &declaration.declarations {
            let BindingPattern::BindingIdentifier(name) = &binding.id else {
                continue;
            };
            let Some(Expression::CallExpression(call)) =
                binding.init.as_ref().map(Expression::get_inner_expression)
            else {
                continue;
            };
            if call.optional {
                continue;
            }
            let Expression::Identifier(callee) = call.callee.get_inner_expression() else {
                continue;
            };
            rows.push((
                CompactString::new(name.name.as_str()),
                BindingInitializerFact {
                    callee: CompactString::new(callee.name.as_str()),
                    span: (call.span.start, call.span.end),
                },
            ));
        }
    }
    rows.sort_by(|a, b| a.0.cmp(&b.0));
    rows
}
