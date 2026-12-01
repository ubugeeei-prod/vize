//! Vue computed identity and getter-local versus external binding ownership.
//!
//! Rebinding a plain `let`/`var` declared outside the getter (a memoization
//! cache such as `last = source.value`) changes no reactive state, so only
//! rebinding a binding that may hold one (a ref, reactive object, prop,
//! parameter or unknown call result) is reported. Member writes are unchanged:
//! they mutate the value the binding holds.

use super::{GetterBody, ScriptLintResult, SideEffectVisitor, accessor_object_getter};
use crate::linter::sfc_scripts::BlockSemantic;
use oxc_ast::ast::{
    AssignmentTarget, BindingPattern, CallExpression, Expression, IdentifierReference,
    ImportDeclaration, ImportDeclarationSpecifier, Program, SimpleAssignmentTarget, Statement,
    VariableDeclaration, VariableDeclarationKind,
};
use oxc_ast_visit::{
    Visit,
    walk::{walk_call_expression, walk_variable_declaration},
};
use oxc_semantic::{Scoping, SemanticBuilderReturn};
use oxc_span::Span;
use oxc_syntax::symbol::SymbolId;
use vize_l0::FxHashMap;

#[derive(Clone, Copy, PartialEq, Eq)]
enum VueBinding {
    Computed,
    Namespace,
}

struct Bindings<'semantic> {
    identities: FxHashMap<SymbolId, VueBinding>,
    /// `let`/`var` symbols mapped to whether every declarator is plain.
    plain_lets: FxHashMap<SymbolId, bool>,
    scoping: &'semantic Scoping,
}

/// Getter ownership: which writes reach state declared outside the getter.
#[derive(Clone, Copy)]
pub(super) struct External<'rule> {
    scoping: &'rule Scoping,
    plain_lets: &'rule FxHashMap<SymbolId, bool>,
    getter: Span,
}

pub(super) fn check_program<'a>(
    program: &'a Program<'a>,
    shared: Option<&'a SemanticBuilderReturn<'a>>,
    offset: usize,
    result: &mut ScriptLintResult,
) {
    // Most scripts have no Vue composition imports. Reuse the parsed AST and
    // build binding identities only for the imported Composition API surface.
    if !program.body.iter().any(|statement| {
        matches!(statement,
        Statement::ImportDeclaration(import) if is_vue_import(import))
    }) {
        return;
    }
    let built = BlockSemantic::of(shared, program, false);
    let semantic = &built.semantic;
    let mut bindings = Bindings {
        identities: FxHashMap::default(),
        plain_lets: FxHashMap::default(),
        scoping: semantic.scoping(),
    };
    for statement in &program.body {
        if let Statement::ImportDeclaration(import) = statement {
            bindings.visit_import_declaration(import);
        }
    }
    bindings.visit_program(program);
    ComputedVisitor {
        bindings: &bindings,
        offset,
        result,
    }
    .visit_program(program);
}

fn is_vue_import(import: &ImportDeclaration<'_>) -> bool {
    !import.import_kind.is_type()
        && crate::rules::script::composition_api::is_composition_api_module(
            import.source.value.as_str(),
        )
}

impl<'a> Visit<'a> for Bindings<'_> {
    fn visit_import_declaration(&mut self, import: &ImportDeclaration<'a>) {
        if !is_vue_import(import) {
            return;
        }
        for specifier in import.specifiers.iter().flatten() {
            let (local, kind) = match specifier {
                ImportDeclarationSpecifier::ImportSpecifier(named)
                    if !named.import_kind.is_type() && named.imported.name() == "computed" =>
                {
                    (&named.local, VueBinding::Computed)
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(namespace) => {
                    (&namespace.local, VueBinding::Namespace)
                }
                _ => continue,
            };
            if let Some(symbol) = local.symbol_id.get() {
                self.identities.insert(symbol, kind);
            }
        }
    }

    fn visit_variable_declaration(&mut self, declaration: &VariableDeclaration<'a>) {
        if declaration.kind == VariableDeclarationKind::Const {
            for declarator in &declaration.declarations {
                if let BindingPattern::BindingIdentifier(id) = &declarator.id
                    && let Some(symbol) = id.symbol_id.get()
                    && let Some(init) = &declarator.init
                    && let Some(identity) = self.identity(init)
                {
                    self.identities.insert(symbol, identity);
                }
            }
        } else {
            for declarator in &declaration.declarations {
                if let BindingPattern::BindingIdentifier(id) = &declarator.id
                    && let Some(symbol) = id.symbol_id.get()
                {
                    let plain = declarator
                        .init
                        .as_ref()
                        .is_none_or(|init| self.is_plain_value(init));
                    self.plain_lets
                        .entry(symbol)
                        .and_modify(|all| *all &= plain)
                        .or_insert(plain);
                }
            }
        }
        walk_variable_declaration(self, declaration);
    }
}

impl Bindings<'_> {
    fn identity(&self, expression: &Expression<'_>) -> Option<VueBinding> {
        match expression.get_inner_expression() {
            Expression::Identifier(id) => self.identities.get(&symbol(id, self.scoping)?).copied(),
            Expression::StaticMemberExpression(member) if member.property.name == "computed" => {
                (self.identity(&member.object) == Some(VueBinding::Namespace))
                    .then_some(VueBinding::Computed)
            }
            Expression::ComputedMemberExpression(member)
                if member.static_property_name().as_deref() == Some("computed") =>
            {
                (self.identity(&member.object) == Some(VueBinding::Namespace))
                    .then_some(VueBinding::Computed)
            }
            _ => None,
        }
    }

    /// A value that is never a ref, reactive proxy or prop object: literals,
    /// fresh objects, arrays and functions, primitive-valued operators, and
    /// `new` of an unshadowed built-in constructor.
    fn is_plain_value(&self, expression: &Expression<'_>) -> bool {
        match expression.get_inner_expression() {
            Expression::BooleanLiteral(_)
            | Expression::NullLiteral(_)
            | Expression::NumericLiteral(_)
            | Expression::BigIntLiteral(_)
            | Expression::StringLiteral(_)
            | Expression::RegExpLiteral(_)
            | Expression::TemplateLiteral(_)
            | Expression::ObjectExpression(_)
            | Expression::ArrayExpression(_)
            | Expression::FunctionExpression(_)
            | Expression::ArrowFunctionExpression(_)
            | Expression::ClassExpression(_)
            | Expression::UnaryExpression(_)
            | Expression::BinaryExpression(_) => true,
            Expression::Identifier(id) => id.name == "undefined" && self.is_global(id),
            Expression::ConditionalExpression(conditional) => {
                self.is_plain_value(&conditional.consequent)
                    && self.is_plain_value(&conditional.alternate)
            }
            Expression::LogicalExpression(logical) => {
                self.is_plain_value(&logical.left) && self.is_plain_value(&logical.right)
            }
            Expression::NewExpression(new) => matches!(
                new.callee.get_inner_expression(),
                Expression::Identifier(id)
                    if PLAIN_CONSTRUCTORS.contains(&id.name.as_str()) && self.is_global(id)
            ),
            _ => false,
        }
    }

    /// `id` resolves to no local binding, so it names the global.
    fn is_global(&self, id: &IdentifierReference<'_>) -> bool {
        id.reference_id
            .get()
            .is_some_and(|reference| self.scoping.get_reference(reference).symbol_id().is_none())
    }
}

/// Built-in constructors whose `new` result is a fresh, non-reactive value.
const PLAIN_CONSTRUCTORS: &[&str] = &[
    "Array", "Date", "Error", "Map", "Object", "RegExp", "Set", "WeakMap", "WeakSet",
];

struct ComputedVisitor<'rule> {
    bindings: &'rule Bindings<'rule>,
    offset: usize,
    result: &'rule mut ScriptLintResult,
}

impl<'a> Visit<'a> for ComputedVisitor<'_> {
    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        if self.bindings.identity(&call.callee) == Some(VueBinding::Computed)
            && let Some(argument) = call.arguments.first().and_then(|arg| arg.as_expression())
            && let Some(getter) = getter(argument.get_inner_expression())
        {
            let (span, statements) = match getter {
                GetterBody::Function(function) => match &function.body {
                    Some(body) => (function.span, &body.statements),
                    None => return,
                },
                GetterBody::Arrow(arrow) => (arrow.span, &arrow.body.statements),
            };
            let mut visitor = SideEffectVisitor {
                offset: self.offset,
                result: self.result,
                external: Some(External {
                    scoping: self.bindings.scoping,
                    plain_lets: &self.bindings.plain_lets,
                    getter: span,
                }),
            };
            for statement in statements {
                visitor.visit_statement(statement);
            }
        }
        walk_call_expression(self, call);
    }
}

fn getter<'a>(expression: &'a Expression<'a>) -> Option<GetterBody<'a>> {
    match expression {
        Expression::FunctionExpression(function) => Some(GetterBody::Function(function)),
        Expression::ArrowFunctionExpression(arrow) => Some(GetterBody::Arrow(arrow)),
        Expression::ObjectExpression(object) => accessor_object_getter(object),
        _ => None,
    }
}

fn symbol(id: &IdentifierReference<'_>, scoping: &Scoping) -> Option<SymbolId> {
    scoping.get_reference(id.reference_id.get()?).symbol_id()
}

pub(super) fn root_is_external(
    expression: &Expression<'_>,
    external: Option<External<'_>>,
) -> bool {
    match expression.get_inner_expression() {
        Expression::Identifier(id) => external_symbol(id, external).is_some(),
        Expression::StaticMemberExpression(member) => root_is_external(&member.object, external),
        Expression::ComputedMemberExpression(member) => root_is_external(&member.object, external),
        Expression::PrivateFieldExpression(member) => root_is_external(&member.object, external),
        _ => false, // fresh arrays, copies, calls and literal objects own their receiver
    }
}

/// The symbol `id` names when it is declared outside the getter.
fn external_symbol(
    id: &IdentifierReference<'_>,
    external: Option<External<'_>>,
) -> Option<SymbolId> {
    let External {
        scoping, getter, ..
    } = external?;
    let symbol = symbol(id, scoping)?;
    // eslint-plugin-vue skips import bindings: `arrays.reverse(list)` calls an
    // exported helper, and a namespace object cannot be mutated.
    if scoping.symbol_flags(symbol).is_import() {
        return None;
    }
    let declaration = scoping.symbol_span(symbol);
    (declaration.start < getter.start || declaration.end > getter.end).then_some(symbol)
}

/// Rebinding `id` (`id = …`, `id++`) reaches outer state unless `id` is a
/// plain `let`/`var` cache: rebinding one replaces a value no reactive effect
/// tracks.
fn rebinding_is_external(id: &IdentifierReference<'_>, external: Option<External<'_>>) -> bool {
    let Some(symbol) = external_symbol(id, external) else {
        return false;
    };
    external.is_some_and(|external| external.plain_lets.get(&symbol) != Some(&true))
}

pub(super) fn assignment_is_external(
    target: &AssignmentTarget<'_>,
    external: Option<External<'_>>,
) -> bool {
    target
        .as_simple_assignment_target()
        .is_some_and(|target| simple_target_is_external(target, external))
}

pub(super) fn simple_target_is_external(
    target: &SimpleAssignmentTarget<'_>,
    external: Option<External<'_>>,
) -> bool {
    match target {
        SimpleAssignmentTarget::AssignmentTargetIdentifier(id) => {
            rebinding_is_external(id, external)
        }
        SimpleAssignmentTarget::StaticMemberExpression(member) => {
            root_is_external(&member.object, external)
        }
        SimpleAssignmentTarget::ComputedMemberExpression(member) => {
            root_is_external(&member.object, external)
        }
        _ => false,
    }
}
