//! Ownership needed by a structurally admissible classic map callback.
//!
//! Only the target-selected producer calls this allocation-free local visitor.
//! Original semantic IDs distinguish a private function name from equal outer
//! names and shadows. OXC has no implicit `arguments` symbol: its lexical
//! function owner is tracked separately from explicit bindings.

use oxc_ast::ast::{
    AccessorProperty, BindingIdentifier, BindingPattern, CallExpression, Expression,
    FormalParameters, Function, IdentifierReference, NewTarget, PropertyDefinition, Statement,
    StaticBlock, ThisExpression,
};
use oxc_ast_visit::{Visit, walk};
use oxc_semantic::Scoping;
use oxc_syntax::{
    scope::{ScopeFlags, ScopeId},
    symbol::SymbolId,
};
use vize_shared_lib::ensure_sufficient_stack;

#[cfg(test)]
mod tests;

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

/// Original callback bindings can shadow the backend's fixed helper imports.
/// Preserve the prior route when those bindings cannot be proved independent.
pub(super) fn helper_binding_collision(function: &Function<'_>, scopes: &Scoping) -> bool {
    if function.scope_id.get().is_none() {
        return true;
    }
    // The original callback AST supplies exactly its private/parameter/body
    // bindings. Scoping supplies their decoded semantic names; unrelated
    // module scopes never enter this allocation-free walk.
    let mut bindings = HelperBindings {
        scopes,
        collision: false,
    };
    bindings.visit_function(function, ScopeFlags::Function);
    bindings.collision
}

/// Preserve the prior helper namespace when authored bindings, free names or
/// direct eval could observe an introduced import. Cached once per lowerer.
pub(super) fn module_helper_binding_collision(scopes: &Scoping) -> bool {
    let alias = vize_atelier_core::codegen::is_runtime_helper_alias;
    scopes.root_scope_flags().contains_direct_eval()
        || scopes
            .root_unresolved_references()
            .keys()
            .any(|name| alias(name.as_str()))
        || scopes.iter_bindings().any(|(_, bindings)| {
            bindings
                .values()
                .any(|symbol| alias(scopes.symbol_name(*symbol)))
        })
}

/// The generated render closure has fixed parameters. Do not move a newly
/// admitted call into that closure if it could capture an authored reference.
pub(super) fn module_render_parameter_reference(scopes: &Scoping) -> bool {
    let parameter = |name: &str| matches!(name, "_ctx" | "_cache");
    scopes
        .root_unresolved_references()
        .keys()
        .any(|name| parameter(name.as_str()))
        || scopes.symbol_names().any(parameter)
}

struct HelperBindings<'s> {
    scopes: &'s Scoping,
    collision: bool,
}

impl<'a> Visit<'a> for HelperBindings<'_> {
    fn visit_binding_identifier(&mut self, binding: &BindingIdentifier<'a>) {
        self.collision |= binding.symbol_id.get().is_none_or(|symbol| {
            vize_atelier_core::codegen::is_runtime_helper_alias(self.scopes.symbol_name(symbol))
        });
    }
    fn visit_binding_pattern(&mut self, pattern: &BindingPattern<'a>) {
        if !self.collision {
            ensure_sufficient_stack(|| walk::walk_binding_pattern(self, pattern));
        }
    }
    fn visit_expression(&mut self, expression: &Expression<'a>) {
        if !self.collision {
            ensure_sufficient_stack(|| walk::walk_expression(self, expression));
        }
    }
    fn visit_statement(&mut self, statement: &Statement<'a>) {
        if !self.collision {
            ensure_sufficient_stack(|| walk::walk_statement(self, statement));
        }
    }
    fn visit_function(&mut self, function: &Function<'a>, flags: ScopeFlags) {
        if !self.collision {
            ensure_sufficient_stack(|| walk::walk_function(self, function, flags));
        }
    }
    fn visit_jsx_element(&mut self, element: &oxc_ast::ast::JSXElement<'a>) {
        if !self.collision {
            ensure_sufficient_stack(|| walk::walk_jsx_element(self, element));
        }
    }
    fn visit_jsx_fragment(&mut self, fragment: &oxc_ast::ast::JSXFragment<'a>) {
        if !self.collision {
            ensure_sufficient_stack(|| walk::walk_jsx_fragment(self, fragment));
        }
    }
    fn visit_jsx_element_name(&mut self, _: &oxc_ast::ast::JSXElementName<'a>) {
        // JSX tag names contain references and property names, never bindings.
    }
}

/// The first retained slice owns ordinary intrinsic markup only. Components,
/// directives, slots, fragments and cached values keep their old route.
pub(super) fn supports_element(element: &oxc_ast::ast::JSXElement<'_>) -> bool {
    if has_directive(element, &["v-if", "v-else", "v-else-if", "v-for"]) {
        return false;
    }
    let mut supported = SupportedMarkup {
        supported: true,
        opaque_expression: false,
        root_profile: false,
    };
    supported.visit_jsx_element(element);
    supported.supported
}

/// A retained call changes the emitter for its complete root. Inspect every
/// authored child, including later or overridden slot content, before doing so.
pub(super) fn supports_root(element: &oxc_ast::ast::JSXElement<'_>) -> bool {
    let mut supported = SupportedMarkup {
        supported: true,
        opaque_expression: false,
        root_profile: true,
    };
    supported.visit_jsx_element(element);
    supported.supported
}

pub(super) fn supports_tag(element: &oxc_ast::ast::JSXElement<'_>) -> bool {
    let name = match &element.opening_element.name {
        oxc_ast::ast::JSXElementName::Identifier(name) => name.name.as_str(),
        oxc_ast::ast::JSXElementName::IdentifierReference(name) => name.name.as_str(),
        _ => return false,
    };
    (vize_shared_lib::is_html_tag(name) || vize_shared_lib::is_svg_tag(name))
        && !matches!(name, "slot" | "template" | "style")
}

/// Only the final return element is lowered; all other chunks remain authored JS.
pub(super) fn single_render_hole(
    call: &CallExpression<'_>,
    params: &FormalParameters<'_>,
    prefix: &[Statement<'_>],
) -> bool {
    let mut header = SupportedMarkup {
        supported: true,
        opaque_expression: true,
        root_profile: false,
    };
    header.visit_expression(&call.callee);
    header.visit_formal_parameters(params);
    for statement in prefix {
        header.visit_statement(statement);
    }
    header.supported
}

fn has_directive(element: &oxc_ast::ast::JSXElement<'_>, names: &[&str]) -> bool {
    element.opening_element.attributes.iter().any(|item| {
        let oxc_ast::ast::JSXAttributeItem::Attribute(attribute) = item else {
            return false;
        };
        names.contains(&attribute_name(&attribute.name))
    })
}

fn attribute_name<'a>(name: &'a oxc_ast::ast::JSXAttributeName<'_>) -> &'a str {
    match name {
        oxc_ast::ast::JSXAttributeName::Identifier(identifier) => identifier.name.as_str(),
        oxc_ast::ast::JSXAttributeName::NamespacedName(named) => named.namespace.name.as_str(),
    }
}

struct SupportedMarkup {
    supported: bool,
    opaque_expression: bool,
    root_profile: bool,
}
impl SupportedMarkup {
    fn opaque(&mut self, visit: impl FnOnce(&mut Self)) {
        let previous = self.opaque_expression;
        self.opaque_expression = true;
        if self.supported {
            visit(self);
        }
        self.opaque_expression = previous;
    }
}
impl<'a> Visit<'a> for SupportedMarkup {
    fn visit_binding_pattern(&mut self, pattern: &BindingPattern<'a>) {
        if self.supported {
            ensure_sufficient_stack(|| walk::walk_binding_pattern(self, pattern));
        }
    }
    fn visit_expression(&mut self, expression: &Expression<'a>) {
        if self.supported {
            ensure_sufficient_stack(|| walk::walk_expression(self, expression));
        }
    }
    fn visit_statement(&mut self, statement: &Statement<'a>) {
        if self.supported {
            ensure_sufficient_stack(|| walk::walk_statement(self, statement));
        }
    }
    fn visit_jsx_fragment(&mut self, _: &oxc_ast::ast::JSXFragment<'a>) {
        self.supported = false;
    }
    fn visit_jsx_attribute_value(&mut self, value: &oxc_ast::ast::JSXAttributeValue<'a>) {
        // The prior L2 route and core emitter have different quoted entity
        // policies. Keep that existing route until cooking is shared.
        if let oxc_ast::ast::JSXAttributeValue::StringLiteral(string) = value
            && string.value.as_str().contains('&')
        {
            self.supported = false;
            return;
        }
        self.opaque(|this| ensure_sufficient_stack(|| walk::walk_jsx_attribute_value(this, value)));
    }
    fn visit_jsx_text(&mut self, text: &oxc_ast::ast::JSXText<'a>) {
        let value = text.value.as_str();
        self.supported &= !value.contains('&') && !value.contains('\r');
    }
    fn visit_jsx_expression_container(
        &mut self,
        container: &oxc_ast::ast::JSXExpressionContainer<'a>,
    ) {
        if self.root_profile && !self.opaque_expression {
            // Callback return markup remains a child of this actual root.
            // Attributes still keep their opaque-expression restriction.
            ensure_sufficient_stack(|| walk::walk_jsx_expression_container(self, container));
            return;
        }
        self.opaque(|this| {
            ensure_sufficient_stack(|| walk::walk_jsx_expression_container(this, container))
        });
    }
    fn visit_jsx_spread_attribute(&mut self, spread: &oxc_ast::ast::JSXSpreadAttribute<'a>) {
        self.opaque(|this| {
            ensure_sufficient_stack(|| walk::walk_jsx_spread_attribute(this, spread))
        });
    }
    fn visit_jsx_spread_child(&mut self, _: &oxc_ast::ast::JSXSpreadChild<'a>) {
        self.supported = false;
    }
    fn visit_jsx_element(&mut self, element: &oxc_ast::ast::JSXElement<'a>) {
        if self.opaque_expression {
            self.supported = false;
            return;
        }
        self.supported &= supports_tag(element);
        self.supported &= !element.opening_element.attributes.iter().any(|item| {
            let oxc_ast::ast::JSXAttributeItem::Attribute(attribute) = item else {
                return false;
            };
            let name = attribute_name(&attribute.name);
            name.starts_with("v-") || matches!(name, "vModel" | "vModels" | "vSlots")
        });
        if self.supported {
            ensure_sufficient_stack(|| walk::walk_jsx_element(self, element));
        }
    }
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
        if self.self_symbol.is_none() && (!self.lexical_owner || reference.name != "arguments") {
            return;
        }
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
