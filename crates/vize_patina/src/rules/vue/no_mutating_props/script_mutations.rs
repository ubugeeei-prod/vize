//! Mutation targets for `defineProps` bindings in `<script setup>`.
//!
//! Symbol IDs are used instead of names so a function parameter or block-local
//! variable that shadows `props` cannot inherit the component prop's readonly
//! status. Only unresolved calls to Vue's compiler macros are accepted; a
//! user-defined function named `defineProps` is an ordinary local initializer.

mod calls;
mod depth;
pub(super) use calls::scoped_mutating_call_target;

pub(super) use self::depth::ScriptPropMutationKind;
use self::depth::{
    MutationOperation, PropBindingKind, assignment_member_depth, expression_member_depth,
    script_mutation_kind,
};

use crate::linter::sfc_scripts::BlockSemantic;
use crate::script_pass::{NodeRule, Root, ScriptPass, TypeSyntax, Walk};
use oxc_ast::ast::{
    Argument, AssignmentExpression, BindingPattern, CallExpression, Expression, FormalParameters,
    FunctionBody, IdentifierReference, ObjectPropertyKind, Program, PropertyKey,
    SimpleAssignmentTarget, Statement, UnaryExpression, UpdateExpression,
};
use oxc_ast::{AstKind, AstType};
use oxc_semantic::{Scoping, SemanticBuilderReturn};
use oxc_span::{GetSpan, Span};
use oxc_syntax::operator::UnaryOperator;
use oxc_syntax::symbol::SymbolId;
use vize_l0::{FxHashMap, FxHashSet, String};

pub(super) struct ScriptPropMutation {
    pub(super) target: String,
    pub(super) span: Span,
    pub(super) kind: ScriptPropMutationKind,
}

pub(super) fn find_prop_mutations<'a>(
    source: &str,
    program: &'a Program<'a>,
    shared: Option<&'a SemanticBuilderReturn<'a>>,
    index: Option<&'a crate::script_index::ProgramIndex<'a>>,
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

    let collector = MutationCollector {
        source,
        scoping,
        prop_symbols: &prop_symbols,
        mutations: Vec::new(),
    };
    let mut mutations = ScriptPass::walk_in(index, collector, Root::Program(program))
        .map(|(collector, _)| collector.mutations)
        .unwrap_or_default();
    mutations.sort_unstable_by_key(|mutation| (mutation.span.start, mutation.span.end));
    mutations
}

pub(super) fn find_setup_parameter_mutations(
    source: &str,
    scoping: &Scoping,
    params: &FormalParameters<'_>,
    body: &FunctionBody<'_>,
) -> Vec<ScriptPropMutation> {
    let mut prop_symbols = FxHashMap::default();
    let Some(parameter) = params.items.first() else {
        return Vec::new();
    };
    collect_parameter_symbols(
        &parameter.pattern,
        &mut prop_symbols,
        PropBindingKind::SetupObject,
    );
    if prop_symbols.is_empty() {
        return Vec::new();
    }
    let collector = MutationCollector {
        source,
        scoping,
        prop_symbols: &prop_symbols,
        mutations: Vec::new(),
    };
    let Some((mut collector, _)) = ScriptPass::walk(collector, Root::FunctionBody(body)) else {
        return Vec::new();
    };
    collector
        .mutations
        .sort_unstable_by_key(|mutation| (mutation.span.start, mutation.span.end));
    collector.mutations
}

fn collect_parameter_symbols(
    pattern: &BindingPattern<'_>,
    symbols: &mut FxHashMap<SymbolId, PropBindingKind>,
    kind: PropBindingKind,
) {
    match pattern {
        BindingPattern::BindingIdentifier(identifier) => {
            if let Some(symbol) = identifier.symbol_id.get() {
                symbols.insert(symbol, kind);
            }
        }
        BindingPattern::ObjectPattern(object) => {
            for property in &object.properties {
                collect_parameter_symbols(&property.value, symbols, PropBindingKind::SetupValue);
            }
            if let Some(rest) = &object.rest {
                collect_parameter_symbols(&rest.argument, symbols, PropBindingKind::SetupRest);
            }
        }
        BindingPattern::ArrayPattern(array) => {
            for element in array.elements.iter().flatten() {
                collect_parameter_symbols(element, symbols, PropBindingKind::SetupValue);
            }
            if let Some(rest) = &array.rest {
                collect_parameter_symbols(&rest.argument, symbols, PropBindingKind::SetupRest);
            }
        }
        BindingPattern::AssignmentPattern(assignment) => {
            collect_parameter_symbols(&assignment.left, symbols, kind)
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

pub(crate) struct MutationCollector<'s> {
    source: &'s str,
    scoping: &'s Scoping,
    prop_symbols: &'s FxHashMap<SymbolId, PropBindingKind>,
    mutations: Vec<ScriptPropMutation>,
}

impl MutationCollector<'_> {
    fn record_assignment(&mut self, target: &SimpleAssignmentTarget<'_>, mutation_span: Span) {
        let Some(reference) = target_reference(target) else {
            return;
        };
        self.record_reference(
            reference,
            target.span(),
            mutation_span,
            MutationOperation::Assign,
            assignment_member_depth(target),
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
            expression_member_depth(target),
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
            expression_member_depth(target),
        );
    }

    fn record_reference(
        &mut self,
        reference: &IdentifierReference<'_>,
        target_span: Span,
        mutation_span: Span,
        operation: MutationOperation,
        member_depth: u8,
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

        let Some(kind) = script_mutation_kind(binding_kind, operation, member_depth) else {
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
            kind,
        });
    }
}

impl<'a> MutationCollector<'_> {
    fn on_assignment_expression(&mut self, expression: &AssignmentExpression<'a>) {
        if let Some(target) = expression.left.as_simple_assignment_target() {
            self.record_assignment(target, expression.span);
        }
    }

    fn on_update_expression(&mut self, expression: &UpdateExpression<'a>) {
        self.record_assignment(&expression.argument, expression.span);
    }

    fn on_unary_expression(&mut self, expression: &UnaryExpression<'a>) {
        if expression.operator == UnaryOperator::Delete {
            self.record_delete(&expression.argument, expression.span);
        }
    }

    fn on_call_expression(&mut self, expression: &CallExpression<'a>) {
        if let Some(target) = scoped_mutating_call_target(expression, self.scoping) {
            self.record_mutating_call(target, expression.span);
        }
    }
}

impl<'a> NodeRule<'a> for MutationCollector<'_> {
    const ENTER: &'static [AstType] = &[
        AstType::AssignmentExpression,
        AstType::UpdateExpression,
        AstType::UnaryExpression,
        AstType::CallExpression,
    ];
    const TYPES: TypeSyntax = TypeSyntax::All;

    fn enter(
        &mut self,
        kind: AstKind<'a>,
        _result: &mut crate::rules::script::ScriptLintResult,
    ) -> Walk {
        match kind {
            AstKind::AssignmentExpression(it) => self.on_assignment_expression(it),
            AstKind::UpdateExpression(it) => self.on_update_expression(it),
            AstKind::UnaryExpression(it) => self.on_unary_expression(it),
            AstKind::CallExpression(it) => self.on_call_expression(it),
            _ => {}
        }
        Walk::Children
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
