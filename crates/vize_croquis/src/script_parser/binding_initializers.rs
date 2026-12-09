//! Lexical declaration metadata folded into the existing statement visit.
use super::ScriptParseResult;
use crate::facts::BindingInitializerFact;
use crate::scope::ScopeData;
use oxc_ast::ast::{BindingPattern, Expression, VariableDeclarator};
use vize_carton::CompactString;

impl ScriptParseResult {
    // The ordinary declaration walk only pays this demand guard. Keep the
    // optional AST classification outside its inline hot path.
    #[inline(always)]
    pub(crate) fn note_binding_initializer(&mut self, declaration: &VariableDeclarator<'_>) {
        if self.binding_initializers.is_some() {
            self.note_demanded_initializer(declaration);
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
