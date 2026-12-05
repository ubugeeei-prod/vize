//! Runtime module exports and stable value aliases, without another AST walk.

mod commonjs;

use oxc_ast::{
    AstKind,
    ast::{BindingPattern, Expression, ObjectPattern, PropertyKey},
};
use oxc_syntax::symbol::SymbolId;

use super::ComponentBindings;

#[derive(Clone, Copy)]
pub(crate) enum FactoryValue<'a> {
    Namespace { source: &'a str, mutable: bool },
    Export { source: &'a str, name: &'a str },
}

enum Frame<'a> {
    Symbol(SymbolId),
    Member(&'a str),
}

enum Cursor<'a> {
    Expression(&'a Expression<'a>),
    Symbol(SymbolId),
}

impl<'a> ComponentBindings<'_, 'a> {
    /// Follow one-value edges through the existing semantic declarations.
    /// Provisional cache entries close cycles; frames preserve each alias's
    /// own value while resolving long chains without recursive Rust calls.
    pub(crate) fn factory_value(
        &mut self,
        expression: &'a Expression<'a>,
    ) -> Option<FactoryValue<'a>> {
        let mut cursor = Cursor::Expression(expression);
        let mut frames = Vec::new();
        let mut resolved = loop {
            match cursor {
                Cursor::Expression(expression) => match expression.get_inner_expression() {
                    Expression::Identifier(identifier) => {
                        let Some(symbol) = self.symbol(identifier) else {
                            break None;
                        };
                        cursor = Cursor::Symbol(symbol);
                    }
                    Expression::CallExpression(call) => {
                        let Some(source) = commonjs::required_module(self.semantic, call) else {
                            break None;
                        };
                        break self.commonjs_module_is_stable(source).then_some(
                            FactoryValue::Namespace {
                                source,
                                mutable: true,
                            },
                        );
                    }
                    expression if expression.is_member_expression() => {
                        let member = expression.to_member_expression();
                        let Some(name) = member.static_property_name() else {
                            break None;
                        };
                        frames.push(Frame::Member(name));
                        cursor = Cursor::Expression(member.object());
                    }
                    _ => break None,
                },
                Cursor::Symbol(symbol) => {
                    if let Some(cached) = self.factory_values.get(&symbol) {
                        break *cached;
                    }
                    self.factory_values.insert(symbol, None);
                    frames.push(Frame::Symbol(symbol));
                    if let Some(import) = self.imported_value(symbol) {
                        break Some(import);
                    }
                    let Some(declaration) = self.stable_declaration(symbol) else {
                        break None;
                    };
                    let Some(initializer) = &declaration.init else {
                        break None;
                    };
                    match &declaration.id {
                        BindingPattern::BindingIdentifier(_) => {}
                        BindingPattern::ObjectPattern(pattern) => {
                            let Some(name) = selected_export(pattern, symbol) else {
                                break None;
                            };
                            frames.push(Frame::Member(name));
                        }
                        _ => break None,
                    }
                    cursor = Cursor::Expression(initializer);
                }
            }
        };
        while let Some(frame) = frames.pop() {
            match frame {
                Frame::Member(name) => {
                    resolved = match resolved {
                        Some(FactoryValue::Namespace { source, .. }) => {
                            Some(FactoryValue::Export { source, name })
                        }
                        _ => None,
                    };
                }
                Frame::Symbol(symbol) => {
                    if matches!(
                        resolved,
                        Some(FactoryValue::Namespace { mutable: true, .. })
                    ) && !self.namespace_is_stable(symbol)
                    {
                        resolved = None;
                    }
                    self.factory_values.insert(symbol, resolved);
                }
            }
        }
        resolved
    }

    fn imported_value(&self, symbol: SymbolId) -> Option<FactoryValue<'a>> {
        let node = self.semantic.symbol_declaration(symbol);
        let AstKind::ImportDeclaration(import) = self.semantic.nodes().parent_kind(node.id())
        else {
            return None;
        };
        if import.import_kind.is_type()
            || self
                .semantic
                .symbol_references(symbol)
                .any(|reference| reference.is_write())
        {
            return None;
        }
        let source = import.source.value.as_str();
        match node.kind() {
            AstKind::ImportSpecifier(specifier) if !specifier.import_kind.is_type() => {
                Some(FactoryValue::Export {
                    source,
                    name: specifier.imported.name().as_str(),
                })
            }
            AstKind::ImportNamespaceSpecifier(_) => Some(FactoryValue::Namespace {
                source,
                mutable: false,
            }),
            AstKind::ImportDefaultSpecifier(_) => Some(FactoryValue::Export {
                source,
                name: "default",
            }),
            _ => None,
        }
    }
}

fn selected_export<'a>(pattern: &'a ObjectPattern<'a>, symbol: SymbolId) -> Option<&'a str> {
    for property in &pattern.properties {
        let BindingPattern::BindingIdentifier(binding) = &property.value else {
            continue;
        };
        if binding.symbol_id.get() != Some(symbol) {
            continue;
        }
        return match &property.key {
            PropertyKey::StaticIdentifier(key) if !property.computed => Some(key.name.as_str()),
            PropertyKey::StringLiteral(key) => Some(key.value.as_str()),
            _ => None,
        };
    }
    None
}
