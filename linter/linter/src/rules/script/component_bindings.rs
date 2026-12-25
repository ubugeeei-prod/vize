//! Lexical import provenance and stable options identity, shared by script rules.

mod factory_values;
pub(crate) use factory_values::FactoryValue;

use oxc_ast::{
    AstKind,
    ast::{
        BindingPattern, Expression, IdentifierReference, ImportSpecifier, ObjectExpression,
        VariableDeclarator,
    },
};
use oxc_semantic::{Scoping, Semantic};
use oxc_syntax::symbol::SymbolId;
use vize_shared_lib::FxHashMap;

/// Erased type/ambient declarations do not provide a runtime value.
pub(crate) fn runtime_symbol(
    scoping: &Scoping,
    identifier: &IdentifierReference<'_>,
) -> Option<SymbolId> {
    let symbol = identifier
        .reference_id
        .get()
        .and_then(|reference| scoping.get_reference(reference).symbol_id())?;
    let flags = scoping.symbol_flags(symbol);
    (flags.is_value() && !flags.is_type_import() && !flags.is_ambient()).then_some(symbol)
}

pub(crate) enum ImportKind<'a> {
    Named(&'a ImportSpecifier<'a>),
    Namespace,
    Default,
}

pub(crate) struct ImportBinding<'a> {
    pub(crate) source: &'a str,
    pub(crate) kind: ImportKind<'a>,
}

pub(crate) struct ComponentBindings<'s, 'a> {
    semantic: &'s Semantic<'a>,
    objects: FxHashMap<SymbolId, Option<&'a ObjectExpression<'a>>>,
    factory_values: FxHashMap<SymbolId, Option<FactoryValue<'a>>>,
    namespace_safety: FxHashMap<SymbolId, bool>,
    commonjs_safety: FxHashMap<&'a str, bool>,
    commonjs_scanned: bool,
}

impl<'s, 'a> ComponentBindings<'s, 'a> {
    pub(crate) fn new(semantic: &'s Semantic<'a>) -> Self {
        Self {
            semantic,
            objects: FxHashMap::default(),
            factory_values: FxHashMap::default(),
            namespace_safety: FxHashMap::default(),
            commonjs_safety: FxHashMap::default(),
            commonjs_scanned: false,
        }
    }

    pub(crate) fn symbol(&self, identifier: &IdentifierReference<'_>) -> Option<SymbolId> {
        runtime_symbol(self.semantic.scoping(), identifier)
    }

    pub(crate) fn import(&self, identifier: &IdentifierReference<'_>) -> Option<ImportBinding<'a>> {
        let symbol = self.symbol(identifier)?;
        let node = self.semantic.symbol_declaration(symbol);
        let kind = match node.kind() {
            AstKind::ImportSpecifier(specifier) if !specifier.import_kind.is_type() => {
                ImportKind::Named(specifier)
            }
            AstKind::ImportNamespaceSpecifier(_) => ImportKind::Namespace,
            AstKind::ImportDefaultSpecifier(_) => ImportKind::Default,
            _ => return None,
        };
        let AstKind::ImportDeclaration(import) = self.semantic.nodes().parent_kind(node.id())
        else {
            return None;
        };
        (!import.import_kind.is_type()).then_some(ImportBinding {
            source: import.source.value.as_str(),
            kind,
        })
    }

    /// A literal, or a simple variable with stable object identity. Unlike a
    /// name table, each alias is resolved where that reference occurs. Runtime
    /// writes refuse provenance; unchanged let/var bindings remain supported.
    pub(crate) fn object<'node>(
        &mut self,
        expression: &'node Expression<'a>,
    ) -> Option<&'node ObjectExpression<'a>>
    where
        'a: 'node,
    {
        match expression.get_inner_expression() {
            Expression::ObjectExpression(object) => Some(object),
            Expression::Identifier(identifier) => self
                .symbol(identifier)
                .and_then(|symbol| self.object_symbol(symbol)),
            _ => None,
        }
    }

    fn object_symbol(&mut self, mut symbol: SymbolId) -> Option<&'a ObjectExpression<'a>> {
        let mut path = Vec::new();
        let resolved = loop {
            if let Some(cached) = self.objects.get(&symbol) {
                break *cached;
            }
            // A provisional refusal closes cycles without recursive alias walks.
            self.objects.insert(symbol, None);
            path.push(symbol);
            let Some(initializer) = self.stable_initializer(symbol) else {
                break None;
            };
            match initializer.get_inner_expression() {
                Expression::ObjectExpression(object) => break Some(object.as_ref()),
                Expression::Identifier(identifier) => {
                    let Some(next) = self.symbol(identifier) else {
                        break None;
                    };
                    symbol = next;
                }
                _ => break None,
            }
        };
        for symbol in path {
            self.objects.insert(symbol, resolved);
        }
        resolved
    }

    fn stable_initializer(&self, symbol: SymbolId) -> Option<&'a Expression<'a>> {
        let declaration = self.stable_declaration(symbol)?;
        matches!(declaration.id, BindingPattern::BindingIdentifier(_)).then_some(())?;
        declaration.init.as_ref()
    }

    fn stable_declaration(&self, symbol: SymbolId) -> Option<&'a VariableDeclarator<'a>> {
        let scoping = self.semantic.scoping();
        let flags = scoping.symbol_flags(symbol);
        if !flags.is_value()
            || flags.is_ambient()
            || flags.is_type_import()
            || !scoping.symbol_redeclarations(symbol).is_empty()
            || self
                .semantic
                .symbol_references(symbol)
                .any(|reference| reference.is_write())
        {
            return None;
        }
        let AstKind::VariableDeclarator(declaration) =
            self.semantic.symbol_declaration(symbol).kind()
        else {
            return None;
        };
        Some(declaration)
    }
}
