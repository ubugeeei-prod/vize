//! Lexical declaration metadata folded into the existing statement visit.
use super::ScriptParseResult;
use crate::facts::BindingInitializerFact;
use crate::scope::ScopeData;
use oxc_ast::ast::{BindingPattern, Expression, Statement, VariableDeclarator};
use vize_carton::CompactString;

impl ScriptParseResult {
    /// Observe direct declarations during the demanded top-level statement
    /// fold. Ordinary analysis never calls this optional classifier.
    pub(crate) fn note_statement_initializers(&mut self, statement: &Statement<'_>) {
        let Statement::VariableDeclaration(declaration) = statement else {
            return;
        };
        for binding in &declaration.declarations {
            self.note_demanded_initializer(binding);
        }
    }

    #[inline(never)]
    fn note_demanded_initializer(&mut self, declaration: &VariableDeclarator<'_>) {
        if !matches!(
            self.scopes.current_scope().data(),
            ScopeData::ScriptSetup(_)
        ) {
            return;
        }
        let BindingPattern::BindingIdentifier(binding) = &declaration.id else {
            return;
        };
        let Some(Expression::CallExpression(call)) = declaration
            .init
            .as_ref()
            .map(Expression::get_inner_expression)
        else {
            return;
        };
        let Expression::Identifier(callee) = call.callee.get_inner_expression() else {
            return;
        };
        if call.optional {
            return;
        }
        if let Some(initializers) = self.binding_initializers.as_mut() {
            initializers.insert(
                CompactString::new(binding.name.as_str()),
                BindingInitializerFact {
                    callee: CompactString::new(callee.name.as_str()),
                    span: (call.span.start, call.span.end),
                },
            );
        }
    }
}
