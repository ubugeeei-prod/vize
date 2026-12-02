use super::reads::collect_argument_deps;
use alloc::collections::BTreeSet;
use oxc_ast::ast::{BindingPattern, CallExpression, Declaration, Expression, Statement};
use oxc_span::SourceType;
use vize_l0::{CompactString, FxHashMap, FxHashSet, SmallVec, cstr};
use vize_l1::{
    container::vue::ScriptRole,
    embed::authored_program::{
        AuthoredProgram,
        declarations::{
            DeclarationExport, DeclarationSyntaxError, ScriptDeclaration, ScriptDeclarationKind,
            ScriptDeclarations,
        },
    },
};
use vize_l2::analysis::effect_graph::EffectGraph;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptEffectError {
    Source,
    Grammar,
    Syntax(DeclarationSyntaxError),
    OverlappingBlocks,
}

/// Exact original source and requested grammar for one script role.
pub struct ScriptEffectInput<'p, 'a>(ScriptDeclarations<'p, 'a>);

impl<'p, 'a> ScriptEffectInput<'p, 'a> {
    pub fn new(
        source: &str,
        lang: Option<&str>,
        original: &'p AuthoredProgram<'a>,
    ) -> Result<Self, ScriptEffectError> {
        if !core::ptr::eq(source, original.block().source()) {
            return Err(ScriptEffectError::Source);
        }
        let path = match lang.map(str::trim) {
            Some(lang) if lang.eq_ignore_ascii_case("jsx") => "script.jsx",
            Some(lang) if lang.eq_ignore_ascii_case("tsx") => "script.tsx",
            Some(lang) if lang.eq_ignore_ascii_case("ts") => "script.ts",
            _ => "script.js",
        };
        if original.source_type() != SourceType::from_path(path).unwrap_or_default() {
            return Err(ScriptEffectError::Grammar);
        }
        ScriptDeclarations::new(original)
            .map(Self)
            .map_err(ScriptEffectError::Syntax)
    }
}

/// Lower both original scripts in ordinary/setup scope order. The observer
/// sees every declaration occurrence with its original file coordinates.
pub fn visit_sfc_effect_facts(
    ordinary: Option<&ScriptEffectInput<'_, '_>>,
    setup: Option<&ScriptEffectInput<'_, '_>>,
    mut report: impl FnMut(ScriptRole, ScriptDeclaration<'_>),
) -> Result<EffectGraph, ScriptEffectError> {
    if let (Some(ordinary), Some(setup)) = (ordinary, setup) {
        let a = ordinary.0.block();
        let b = setup.0.block();
        if !core::ptr::eq(a.root_source(), b.root_source()) {
            return Err(ScriptEffectError::Source);
        }
        if a.start() < b.end() && b.start() < a.end() {
            return Err(ScriptEffectError::OverlappingBlocks);
        }
    }
    let mut context = Scope::default();
    let mut graph = EffectGraph::default();
    for (role, script) in [(ScriptRole::Ordinary, ordinary), (ScriptRole::Setup, setup)] {
        if let Some(script) = script {
            lower_role(script, role, &mut context, &mut graph, &mut report);
        }
    }
    Ok(graph)
}

#[derive(Default)]
struct Scope {
    aliases: FxHashMap<CompactString, CompactString>,
    blocked: FxHashSet<CompactString>,
    sources: FxHashSet<CompactString>,
    nodes: FxHashMap<CompactString, CompactString>,
}

/// A direct initializer or expression statement call, in authored order.
/// This borrows the original AST and never creates a second syntax owner.
struct CallFact<'p, 'a> {
    call: &'p CallExpression<'a>,
    binding: Option<&'a str>,
}

fn lower_role<'p, 'a>(
    script: &ScriptEffectInput<'p, 'a>,
    role: ScriptRole,
    scope: &mut Scope,
    graph: &mut EffectGraph,
    report: &mut impl FnMut(ScriptRole, ScriptDeclaration<'a>),
) {
    let prefix = match role {
        ScriptRole::Ordinary => "script",
        ScriptRole::Setup => "setup",
    };
    let mut aliases = SmallVec::<[(&str, &str); 4]>::new();
    let mut calls = SmallVec::<[CallFact<'p, 'a>; 8]>::new();
    script.0.visit_with_statements(
        |declaration| {
            report(role, declaration);
            if declaration.export != DeclarationExport::Default
                && matches!(
                    declaration.kind,
                    ScriptDeclarationKind::Import { type_only: false }
                        | ScriptDeclarationKind::Variable(_)
                        | ScriptDeclarationKind::Function
                        | ScriptDeclarationKind::Class
                )
            {
                let name = declaration.name;
                scope.aliases.remove(name);
                scope.blocked.insert(CompactString::new(name));
                scope.sources.remove(name);
                scope.nodes.remove(name);
            }
        },
        |statement| {
            if let Statement::ImportDeclaration(import) = statement
                && import.source.value.as_str() == "vue"
                && !import.import_kind.is_type()
            {
                for specifier in import.specifiers.iter().flatten() {
                    if let oxc_ast::ast::ImportDeclarationSpecifier::ImportSpecifier(named) =
                        specifier
                        && !named.import_kind.is_type()
                    {
                        let api = named.imported.name().as_str();
                        if reactive(api) || effect(api) {
                            aliases.push((named.local.name.as_str(), api));
                        }
                    }
                }
            }
            let declaration = match statement {
                Statement::VariableDeclaration(declaration) => Some(declaration.as_ref()),
                Statement::ExportNamedDeclaration(export) => match &export.declaration {
                    Some(Declaration::VariableDeclaration(declaration)) => {
                        Some(declaration.as_ref())
                    }
                    _ => None,
                },
                _ => None,
            };
            if let Some(declaration) = declaration {
                for declarator in &declaration.declarations {
                    if let Some(call) = declarator.init.as_ref().and_then(direct_call) {
                        let binding = match &declarator.id {
                            BindingPattern::BindingIdentifier(id) => Some(id.name.as_str()),
                            _ => None,
                        };
                        calls.push(CallFact { call, binding });
                    }
                }
            } else if let Statement::ExpressionStatement(statement) = statement
                && let Some(call) = direct_call(&statement.expression)
            {
                calls.push(CallFact {
                    call,
                    binding: None,
                });
            }
        },
    );
    for (name, api) in aliases {
        scope
            .aliases
            .insert(CompactString::new(name), CompactString::new(api));
    }
    for name in scope.aliases.keys() {
        scope.blocked.remove(name);
    }
    // Hoisted reactive source identities settle before any argument read,
    // including forward computed references and inherited ordinary bindings.
    for fact in &calls {
        if let Some(binding) = fact.binding
            && api(fact.call, scope).is_some_and(reactive)
        {
            let name = CompactString::new(binding);
            scope.sources.insert(name.clone());
            scope.nodes.insert(name, scoped(prefix, binding));
        }
    }
    for fact in calls {
        let Some(api) = api(fact.call, scope) else {
            continue;
        };
        let from = if api == "computed" {
            let Some(binding) = fact.binding else {
                continue;
            };
            scope
                .nodes
                .get(binding)
                .cloned()
                .unwrap_or_else(|| scoped(prefix, binding))
        } else if effect(api) {
            scoped(prefix, &cstr!("{api}@{}", fact.call.span.start))
        } else {
            continue;
        };
        let Some(argument) = fact.call.arguments.first() else {
            continue;
        };
        let mut dependencies = BTreeSet::new();
        collect_argument_deps(
            argument,
            &scope.sources,
            &FxHashSet::default(),
            &mut dependencies,
        );
        for dependency in dependencies {
            if let Some(to) = scope.nodes.get(&dependency) {
                graph.add_edge(from.clone(), to.clone());
            }
        }
    }
}

fn direct_call<'p, 'a>(expression: &'p Expression<'a>) -> Option<&'p CallExpression<'a>> {
    match expression {
        Expression::CallExpression(call) => Some(call),
        Expression::ParenthesizedExpression(expression) => direct_call(&expression.expression),
        Expression::TSAsExpression(expression) => direct_call(&expression.expression),
        Expression::TSSatisfiesExpression(expression) => direct_call(&expression.expression),
        Expression::TSNonNullExpression(expression) => direct_call(&expression.expression),
        _ => None,
    }
}

fn api<'p>(call: &'p CallExpression<'_>, scope: &'p Scope) -> Option<&'p str> {
    let Expression::Identifier(identifier) = &call.callee else {
        return None;
    };
    let name = identifier.name.as_str();
    if scope.blocked.contains(name) {
        return None;
    }
    Some(scope.aliases.get(name).map_or(name, CompactString::as_str))
}

fn scoped(prefix: &str, name: &str) -> CompactString {
    cstr!("{prefix}:{name}")
}

fn reactive(name: &str) -> bool {
    matches!(
        name,
        "ref"
            | "shallowRef"
            | "reactive"
            | "shallowReactive"
            | "computed"
            | "readonly"
            | "shallowReadonly"
            | "toRef"
            | "toRefs"
            | "customRef"
            | "useTemplateRef"
    )
}

fn effect(name: &str) -> bool {
    matches!(
        name,
        "watch" | "watchEffect" | "watchPostEffect" | "watchSyncEffect"
    )
}
