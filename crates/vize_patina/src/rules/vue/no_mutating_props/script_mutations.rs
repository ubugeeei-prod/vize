//! Mutation targets for `defineProps` bindings in `<script setup>`.
//!
//! Symbol IDs are used instead of names so a function parameter or block-local
//! variable that shadows `props` cannot inherit the component prop's readonly
//! status. Only unresolved calls to Vue's compiler macros are accepted; a
//! user-defined function named `defineProps` is an ordinary local initializer.

mod depth;

pub(super) use self::depth::ScriptPropMutationKind;
use self::depth::{MutationOperation, PropBindingKind, script_mutation_kind};

use crate::linter::sfc_scripts::BlockSemantic;
use oxc_ast::ast::{
    Argument, AssignmentExpression, BindingPattern, CallExpression, Expression, Function,
    IdentifierReference, ObjectPropertyKind, Program, PropertyKey, SimpleAssignmentTarget,
    Statement, UnaryExpression, UpdateExpression,
};
use oxc_ast_visit::{
    Visit,
    walk::{
        walk_assignment_expression, walk_call_expression, walk_unary_expression,
        walk_update_expression,
    },
};
use oxc_semantic::{Scoping, SemanticBuilder, SemanticBuilderReturn};
use oxc_span::{GetSpan, Span};
use oxc_syntax::operator::UnaryOperator;
use oxc_syntax::symbol::SymbolId;
use vize_l0::{FxHashMap, FxHashSet, String};

const MUTATING_ARRAY_METHODS: &[&str] = &[
    "push",
    "pop",
    "shift",
    "unshift",
    "reverse",
    "splice",
    "sort",
    "copyWithin",
    "fill",
];

pub(super) struct ScriptPropMutation {
    pub(super) target: String,
    pub(super) span: Span,
    pub(super) kind: ScriptPropMutationKind,
}

pub(super) fn find_prop_mutations<'a>(
    source: &str,
    program: &'a Program<'a>,
    shared: Option<&'a SemanticBuilderReturn<'a>>,
) -> Vec<ScriptPropMutation> {
    if memchr::memmem::find(source.as_bytes(), b"defineProps").is_none() {
        return Vec::new();
    }

    let built = BlockSemantic::of(shared, program, false);
    let semantic = &built.semantic;
    let scoping = semantic.scoping();
    let prop_symbols = collect_prop_symbols(program, scoping);
    if prop_symbols.is_empty() {
        return Vec::new();
    }

    let mut collector = MutationCollector {
        source,
        scoping,
        prop_symbols: &prop_symbols,
        parameter_rebindings_are_local: false,
        mutations: Vec::new(),
    };
    collector.visit_program(program);
    collector
        .mutations
        .sort_unstable_by_key(|mutation| (mutation.span.start, mutation.span.end));
    collector.mutations
}

pub(super) fn find_setup_parameter_mutations(
    source: &str,
    program: &Program<'_>,
    function: &Function<'_>,
) -> Vec<ScriptPropMutation> {
    let semantic = SemanticBuilder::new().build(program).semantic;
    let scoping = semantic.scoping();
    let mut prop_symbols = FxHashMap::default();
    let Some(parameter) = function.params.items.first() else {
        return Vec::new();
    };
    collect_parameter_symbols(&parameter.pattern, &mut prop_symbols, false);
    if prop_symbols.is_empty() {
        return Vec::new();
    }
    let mut collector = MutationCollector {
        source,
        scoping,
        prop_symbols: &prop_symbols,
        parameter_rebindings_are_local: true,
        mutations: Vec::new(),
    };
    if let Some(body) = &function.body {
        collector.visit_function_body(body);
    }
    collector
        .mutations
        .sort_unstable_by_key(|mutation| (mutation.span.start, mutation.span.end));
    collector.mutations
}

fn collect_parameter_symbols(
    pattern: &BindingPattern<'_>,
    symbols: &mut FxHashMap<SymbolId, PropBindingKind>,
    destructured: bool,
) {
    match pattern {
        BindingPattern::BindingIdentifier(identifier) => {
            if let Some(symbol) = identifier.symbol_id.get() {
                symbols.insert(
                    symbol,
                    if destructured {
                        PropBindingKind::Value
                    } else {
                        PropBindingKind::Object
                    },
                );
            }
        }
        BindingPattern::ObjectPattern(object) => {
            for property in &object.properties {
                collect_parameter_symbols(&property.value, symbols, true);
            }
            if let Some(rest) = &object.rest {
                collect_parameter_symbols(&rest.argument, symbols, false);
            }
        }
        BindingPattern::ArrayPattern(array) => {
            for element in array.elements.iter().flatten() {
                collect_parameter_symbols(element, symbols, true);
            }
            if let Some(rest) = &array.rest {
                collect_parameter_symbols(&rest.argument, symbols, true);
            }
        }
        BindingPattern::AssignmentPattern(assignment) => {
            collect_parameter_symbols(&assignment.left, symbols, destructured)
        }
    }
}

/// Collect statically declared runtime prop names and same-named local
/// bindings for template fallbacks.
///
/// Croquis intentionally withholds template binding facts when HTML recovery
/// changes the tree. The authored `v-model` target is still safe to compare
/// against a clean, statically analyzable `defineProps({ ... })` declaration.
/// A derived ref such as `useVModel(props, "value")` is returned as a local
/// binding so it can shadow the runtime prop of the same name.
pub(super) fn runtime_prop_scope<'a>(
    program: &'a Program<'a>,
    shared: Option<&'a SemanticBuilderReturn<'a>>,
) -> (FxHashSet<String>, FxHashSet<String>) {
    let built = BlockSemantic::of(shared, program, false);
    let semantic = &built.semantic;
    let scoping = semantic.scoping();
    let mut props = FxHashSet::default();
    let mut locals = FxHashSet::default();
    for statement in &program.body {
        let Statement::VariableDeclaration(declaration) = statement else {
            continue;
        };
        for declarator in &declaration.declarations {
            if let Some(initializer) = declarator.init.as_ref()
                && let Some(call) = define_props_call(initializer, scoping)
                && let Some(Expression::ObjectExpression(object)) = call
                    .arguments
                    .first()
                    .and_then(Argument::as_expression)
                    .map(Expression::get_inner_expression)
            {
                for property in &object.properties {
                    let ObjectPropertyKind::ObjectProperty(property) = property else {
                        continue;
                    };
                    let name = match &property.key {
                        PropertyKey::StaticIdentifier(identifier) if !property.computed => {
                            Some(identifier.name.as_str())
                        }
                        PropertyKey::StringLiteral(literal) => Some(literal.value.as_str()),
                        _ => None,
                    };
                    if let Some(name) = name {
                        props.insert(String::from(name));
                    }
                }
            }
            if declarator
                .init
                .as_ref()
                .is_some_and(|initializer| is_props_initializer(initializer, scoping))
            {
                continue;
            }
            for identifier in declarator.id.get_binding_identifiers() {
                locals.insert(String::from(identifier.name.as_str()));
            }
        }
    }
    (props, locals)
}

fn collect_prop_symbols(
    program: &Program<'_>,
    scoping: &Scoping,
) -> FxHashMap<SymbolId, PropBindingKind> {
    let mut symbols = FxHashMap::default();
    for statement in &program.body {
        let Statement::VariableDeclaration(declaration) = statement else {
            continue;
        };
        for declarator in &declaration.declarations {
            let Some(initializer) = declarator.init.as_ref() else {
                continue;
            };
            if !is_props_initializer(initializer, scoping) {
                continue;
            }

            match &declarator.id {
                BindingPattern::BindingIdentifier(identifier) => {
                    if let Some(symbol_id) = identifier.symbol_id.get() {
                        symbols.insert(symbol_id, PropBindingKind::Object);
                    }
                }
                pattern => {
                    for identifier in pattern.get_binding_identifiers() {
                        if let Some(symbol_id) = identifier.symbol_id.get() {
                            symbols.insert(symbol_id, PropBindingKind::Value);
                        }
                    }
                }
            }
        }
    }
    symbols
}

fn is_props_initializer(expression: &Expression<'_>, scoping: &Scoping) -> bool {
    let Expression::CallExpression(call) = expression.get_inner_expression() else {
        return false;
    };
    if is_unresolved_macro_call(call, "defineProps", scoping) {
        return true;
    }
    if !is_unresolved_macro_call(call, "withDefaults", scoping) {
        return false;
    }
    call.arguments
        .first()
        .and_then(|argument| argument.as_expression())
        .is_some_and(|argument| is_define_props_expression(argument, scoping))
}

fn define_props_call<'a>(
    expression: &'a Expression<'a>,
    scoping: &Scoping,
) -> Option<&'a CallExpression<'a>> {
    let Expression::CallExpression(call) = expression.get_inner_expression() else {
        return None;
    };
    if is_unresolved_macro_call(call, "defineProps", scoping) {
        return Some(call);
    }
    if !is_unresolved_macro_call(call, "withDefaults", scoping) {
        return None;
    }
    call.arguments
        .first()
        .and_then(Argument::as_expression)
        .and_then(|argument| define_props_call(argument, scoping))
}

fn is_define_props_expression(expression: &Expression<'_>, scoping: &Scoping) -> bool {
    matches!(
        expression.get_inner_expression(),
        Expression::CallExpression(call) if is_unresolved_macro_call(call, "defineProps", scoping)
    )
}

fn is_unresolved_macro_call(call: &CallExpression<'_>, name: &str, scoping: &Scoping) -> bool {
    let Expression::Identifier(callee) = &call.callee else {
        return false;
    };
    if callee.name.as_str() != name {
        return false;
    }
    callee
        .reference_id
        .get()
        .is_some_and(|reference_id| scoping.get_reference(reference_id).symbol_id().is_none())
}

struct MutationCollector<'s> {
    source: &'s str,
    scoping: &'s Scoping,
    prop_symbols: &'s FxHashMap<SymbolId, PropBindingKind>,
    parameter_rebindings_are_local: bool,
    mutations: Vec<ScriptPropMutation>,
}

impl MutationCollector<'_> {
    fn record_assignment(&mut self, target: &SimpleAssignmentTarget<'_>, mutation_span: Span) {
        // A normal setup parameter can be rebound without writing through the
        // props object. Compiler-macro destructuring keeps its readonly policy.
        if self.parameter_rebindings_are_local
            && (matches!(
                target,
                SimpleAssignmentTarget::AssignmentTargetIdentifier(_)
            ) || target.get_expression().is_some_and(|expression| {
                matches!(expression.get_inner_expression(), Expression::Identifier(_))
            }))
        {
            return;
        }
        let Some(reference) = target_reference(target) else {
            return;
        };
        self.record_reference(
            reference,
            target.span(),
            mutation_span,
            MutationOperation::Assign,
        );
    }

    fn record_delete(&mut self, target: &Expression<'_>, mutation_span: Span) {
        let target = target.get_inner_expression();
        let Some(reference) = root_reference(target) else {
            return;
        };
        self.record_reference(
            reference,
            target.span(),
            mutation_span,
            MutationOperation::Assign,
        );
    }

    fn record_mutating_call(&mut self, target: &Expression<'_>, mutation_span: Span) {
        let target = target.get_inner_expression();
        let Some(reference) = root_reference(target) else {
            return;
        };
        self.record_reference(
            reference,
            target.span(),
            mutation_span,
            MutationOperation::MutatingCall,
        );
    }

    fn record_reference(
        &mut self,
        reference: &IdentifierReference<'_>,
        target_span: Span,
        mutation_span: Span,
        operation: MutationOperation,
    ) {
        let Some(reference_id) = reference.reference_id.get() else {
            return;
        };
        let Some(symbol_id) = self.scoping.get_reference(reference_id).symbol_id() else {
            return;
        };
        let Some(binding_kind) = self.prop_symbols.get(&symbol_id).copied() else {
            return;
        };

        let Some(target) = self
            .source
            .get(target_span.start as usize..target_span.end as usize)
        else {
            return;
        };
        self.mutations.push(ScriptPropMutation {
            target: String::from(target),
            span: mutation_span,
            kind: script_mutation_kind(reference.name.as_str(), target, binding_kind, operation),
        });
    }
}

impl<'a> Visit<'a> for MutationCollector<'_> {
    fn visit_assignment_expression(&mut self, expression: &AssignmentExpression<'a>) {
        if let Some(target) = expression.left.as_simple_assignment_target() {
            self.record_assignment(target, expression.span);
        }
        walk_assignment_expression(self, expression);
    }

    fn visit_update_expression(&mut self, expression: &UpdateExpression<'a>) {
        self.record_assignment(&expression.argument, expression.span);
        walk_update_expression(self, expression);
    }

    fn visit_unary_expression(&mut self, expression: &UnaryExpression<'a>) {
        if expression.operator == UnaryOperator::Delete {
            self.record_delete(&expression.argument, expression.span);
        }
        walk_unary_expression(self, expression);
    }

    fn visit_call_expression(&mut self, expression: &CallExpression<'a>) {
        if let Some(target) = mutating_call_target(expression) {
            self.record_mutating_call(target, expression.span);
        }
        walk_call_expression(self, expression);
    }
}

fn target_reference<'a>(
    target: &'a SimpleAssignmentTarget<'a>,
) -> Option<&'a IdentifierReference<'a>> {
    match target {
        SimpleAssignmentTarget::AssignmentTargetIdentifier(identifier) => Some(identifier),
        other if other.is_member_expression() => {
            root_reference(other.to_member_expression().object())
        }
        other => other.get_expression().and_then(root_reference),
    }
}

fn root_reference<'a>(expression: &'a Expression<'a>) -> Option<&'a IdentifierReference<'a>> {
    match expression.get_inner_expression() {
        Expression::Identifier(identifier) => Some(identifier),
        expression if expression.is_member_expression() => {
            root_reference(expression.to_member_expression().object())
        }
        _ => None,
    }
}

pub(super) fn mutating_call_target<'a>(call: &'a CallExpression<'a>) -> Option<&'a Expression<'a>> {
    let (object, property) = static_call_member(&call.callee)?;

    if MUTATING_ARRAY_METHODS.contains(&property) {
        return Some(object);
    }

    if property == "assign"
        && is_identifier_named(object, "Object")
        && let Some(argument) = call.arguments.first().and_then(Argument::as_expression)
    {
        return Some(argument);
    }

    None
}

fn static_call_member<'a>(callee: &'a Expression<'a>) -> Option<(&'a Expression<'a>, &'a str)> {
    match callee.get_inner_expression() {
        Expression::StaticMemberExpression(member) => {
            Some((&member.object, member.property.name.as_str()))
        }
        Expression::ComputedMemberExpression(member) => match member
            .expression
            .get_inner_expression()
        {
            Expression::StringLiteral(property) => Some((&member.object, property.value.as_str())),
            _ => None,
        },
        _ => None,
    }
}

fn is_identifier_named(expression: &Expression<'_>, expected: &str) -> bool {
    matches!(
        expression.get_inner_expression(),
        Expression::Identifier(identifier) if identifier.name.as_str() == expected
    )
}
