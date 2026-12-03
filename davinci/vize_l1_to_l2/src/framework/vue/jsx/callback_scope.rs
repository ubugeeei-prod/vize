//! Ownership needed by a structurally admissible classic map callback.
//!
//! Only the target-selected producer calls this allocation-free local visitor.
//! Original semantic IDs distinguish a private function name from equal outer
//! names and shadows. OXC has no implicit `arguments` symbol: its lexical
//! function owner is tracked separately from explicit bindings.

use oxc_ast::ast::{
    AccessorProperty, BindingPattern, CallExpression, Expression, Function, IdentifierReference,
    NewTarget, PropertyDefinition, Statement, StaticBlock, ThisExpression,
};
use oxc_ast_visit::{Visit, walk};
use oxc_semantic::Scoping;
use oxc_syntax::{
    scope::{ScopeFlags, ScopeId},
    symbol::SymbolId,
};
use vize_l0::ensure_sufficient_stack;

pub(super) fn requires_owner(call: &CallExpression<'_>, scoping: Option<&Scoping>) -> bool {
    let [argument] = call.arguments.as_slice() else {
        return false;
    };
    let Some(Expression::FunctionExpression(callback)) = argument
        .as_expression()
        .map(Expression::get_inner_expression)
    else {
        return false;
    };
    let self_symbol = callback.id.as_ref().and_then(|name| name.symbol_id.get());
    // The actual source factory always has original IDs. A low-level caller
    // without them cannot establish that a named callback is independent.
    if callback.id.is_some() && (scoping.is_none() || self_symbol.is_none()) {
        return true;
    }
    let mut visitor = Owner {
        scoping,
        callback_scope: callback.scope_id.get(),
        self_symbol,
        lexical_owner: true,
        required: false,
    };
    visitor.visit_formal_parameters(&callback.params);
    if let Some(body) = &callback.body {
        visitor.visit_function_body(body);
    }
    visitor.required
}

struct Owner<'s> {
    scoping: Option<&'s Scoping>,
    callback_scope: Option<ScopeId>,
    self_symbol: Option<SymbolId>,
    lexical_owner: bool,
    required: bool,
}

impl Owner<'_> {
    fn without_lexical_owner(&mut self, visit: impl FnOnce(&mut Self)) {
        let previous = self.lexical_owner;
        self.lexical_owner = false;
        visit(self);
        self.lexical_owner = previous;
    }
}

impl<'a> Visit<'a> for Owner<'_> {
    fn visit_binding_pattern(&mut self, pattern: &BindingPattern<'a>) {
        if !self.required {
            ensure_sufficient_stack(|| walk::walk_binding_pattern(self, pattern));
        }
    }

    fn visit_expression(&mut self, expression: &Expression<'a>) {
        if !self.required {
            ensure_sufficient_stack(|| walk::walk_expression(self, expression));
        }
    }

    fn visit_statement(&mut self, statement: &Statement<'a>) {
        if !self.required {
            ensure_sufficient_stack(|| walk::walk_statement(self, statement));
        }
    }

    fn visit_identifier_reference(&mut self, reference: &IdentifierReference<'a>) {
        if self.self_symbol.is_some() && reference.reference_id.get().is_none() {
            // Partially annotated low-level ASTs do not prove independence.
            self.required = true;
        }
        let symbol = reference
            .reference_id
            .get()
            .and_then(|reference| self.scoping?.get_reference(reference).symbol_id());
        if self.self_symbol.is_some() && symbol == self.self_symbol {
            self.required = true;
        }
        if self.lexical_owner && reference.name == "arguments" {
            let explicit_inside_callback = symbol
                .zip(self.callback_scope)
                .zip(self.scoping)
                .is_some_and(|((symbol, callback), scopes)| {
                    let binding = scopes.symbol_scope_id(symbol);
                    binding == callback || scopes.scope_is_descendant_of(binding, callback)
                });
            self.required |= !explicit_inside_callback;
        }
    }

    fn visit_this_expression(&mut self, _: &ThisExpression) {
        self.required |= self.lexical_owner;
    }

    fn visit_new_target(&mut self, _: &NewTarget) {
        self.required |= self.lexical_owner;
    }

    fn visit_function(&mut self, function: &Function<'a>, flags: ScopeFlags) {
        // Still inspect nested functions for references to the callback's
        // private self symbol; their this/arguments/new.target are independent.
        self.without_lexical_owner(|this| walk::walk_function(this, function, flags));
    }

    fn visit_property_definition(&mut self, property: &PropertyDefinition<'a>) {
        // Computed class keys and decorators run in the surrounding owner;
        // field initializers own their this/new.target instead.
        self.visit_decorators(&property.decorators);
        self.visit_property_key(&property.key);
        if let Some(value) = &property.value {
            self.without_lexical_owner(|this| this.visit_expression(value));
        }
    }

    fn visit_accessor_property(&mut self, property: &AccessorProperty<'a>) {
        self.visit_decorators(&property.decorators);
        self.visit_property_key(&property.key);
        if let Some(value) = &property.value {
            self.without_lexical_owner(|this| this.visit_expression(value));
        }
    }

    fn visit_static_block(&mut self, block: &StaticBlock<'a>) {
        self.without_lexical_owner(|this| walk::walk_static_block(this, block));
    }
}
