//! What `script/valid-next-tick` and `vue/next-tick-style` share: finding the
//! `vue` imports that name `nextTick`, resolving a reference to them, and
//! stepping over parentheses.

use oxc_ast::{
    AstKind,
    ast::{BindingIdentifier, ImportDeclarationSpecifier, Program, Statement},
};
use oxc_semantic::{AstNodes, Semantic};
use oxc_syntax::{node::NodeId, symbol::SymbolId};

/// The symbols of the non-type `nextTick` imports from `vue`, and of its
/// namespace imports.
pub(crate) fn vue_imports(program: &Program<'_>) -> (Vec<SymbolId>, Vec<SymbolId>) {
    let (named, namespaces) = vue_import_bindings(program);
    let symbols = |bindings: Vec<&BindingIdentifier<'_>>| {
        bindings
            .into_iter()
            .filter_map(|binding| binding.symbol_id.get())
            .collect()
    };
    (symbols(named), symbols(namespaces))
}

/// The local bindings of the non-type `nextTick` imports from `vue`, and of
/// its namespace imports. Their names need no semantic pass.
pub(crate) fn vue_import_bindings<'p, 'a>(
    program: &'p Program<'a>,
) -> (
    Vec<&'p BindingIdentifier<'a>>,
    Vec<&'p BindingIdentifier<'a>>,
) {
    let mut named = Vec::new();
    let mut namespaces = Vec::new();
    for statement in &program.body {
        let Statement::ImportDeclaration(import) = statement else {
            continue;
        };
        if import.import_kind.is_type() || import.source.value.as_str() != "vue" {
            continue;
        }
        for specifier in import.specifiers.iter().flatten() {
            match specifier {
                ImportDeclarationSpecifier::ImportSpecifier(specifier)
                    if !specifier.import_kind.is_type()
                        && specifier.imported.name() == "nextTick" =>
                {
                    named.push(&specifier.local);
                }
                ImportDeclarationSpecifier::ImportNamespaceSpecifier(specifier) => {
                    namespaces.push(&specifier.local);
                }
                _ => {}
            }
        }
    }
    (named, namespaces)
}

/// Whether `reference` resolves to one of `symbols`.
pub(crate) fn resolves_to(
    semantic: &Semantic<'_>,
    reference: Option<oxc_syntax::reference::ReferenceId>,
    symbols: &[SymbolId],
) -> bool {
    reference
        .and_then(|reference| semantic.scoping().get_reference(reference).symbol_id())
        .is_some_and(|symbol| symbols.contains(&symbol))
}

/// The nearest ancestor that is not a parenthesized expression; ESTree, which
/// the reference rule walks, has no parentheses.
pub(crate) fn parent(nodes: &AstNodes<'_>, node: NodeId) -> NodeId {
    let mut parent = nodes.parent_id(node);
    while matches!(nodes.kind(parent), AstKind::ParenthesizedExpression(_)) {
        parent = nodes.parent_id(parent);
    }
    parent
}
