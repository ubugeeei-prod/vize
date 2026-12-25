//! Requested lexical meaning of a retained L1 Program, never a second parse.

use alloc::vec::Vec;
use oxc_ast::{
    AstKind,
    ast::{
        BindingPattern, Declaration, Expression, IdentifierReference, ModuleExportName, Program,
        Statement, VariableDeclarationKind,
    },
};
use oxc_semantic::{Semantic, SemanticBuilder, SymbolId};

use vize_ir_l1::embed::authored_program::AuthoredProgram;
use vize_shared_lib::Span;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Imported<'a> {
    Named(&'a str),
    Default,
    Namespace,
}

#[derive(Clone, Copy)]
pub(super) struct Import<'a> {
    pub source: &'a str,
    pub imported: Imported<'a>,
}

#[derive(Clone, Copy)]
pub(super) enum Export<'a> {
    Local(SymbolId),
    Expr(&'a Expression<'a>),
    From { source: &'a str, name: &'a str },
}

pub(super) struct Script<'a> {
    pub program: &'a Program<'a>,
    semantic: Semantic<'a>,
    exports: Vec<(&'a str, Export<'a>)>,
    offset: u32,
}

impl<'a> Script<'a> {
    pub fn new(syntax: &'a AuthoredProgram<'a>) -> Option<Self> {
        let parsed = syntax.parsed();
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            return None;
        }
        let program = &parsed.program;
        let semantic = SemanticBuilder::new()
            .with_build_nodes(true)
            .build(program)
            .semantic;
        let mut script = Self {
            program,
            semantic,
            exports: Vec::new(),
            offset: syntax.block().start(),
        };
        script.exports = script.collect_exports();
        Some(script)
    }

    pub fn text(&self, span: oxc_span::Span) -> &str {
        self.program
            .source_text
            .get(span.start as usize..span.end as usize)
            .unwrap_or_default()
    }

    /// Convert the actual Program's body coordinates to its authored root.
    pub fn span(&self, span: oxc_span::Span) -> Span {
        Span::new(span.start + self.offset, span.end + self.offset)
    }

    fn symbol(&self, ident: &IdentifierReference<'a>) -> Option<SymbolId> {
        self.semantic
            .scoping()
            .get_reference(ident.reference_id.get()?)
            .symbol_id()
    }

    pub fn import(&self, ident: &IdentifierReference<'a>) -> Option<Import<'a>> {
        let node = self.semantic.symbol_declaration(self.symbol(ident)?);
        let imported = match node.kind() {
            AstKind::ImportSpecifier(named) => Imported::Named(named.imported.name().as_str()),
            AstKind::ImportDefaultSpecifier(_) => Imported::Default,
            AstKind::ImportNamespaceSpecifier(_) => Imported::Namespace,
            _ => return None,
        };
        let AstKind::ImportDeclaration(declaration) = self.semantic.nodes().parent_kind(node.id())
        else {
            return None;
        };
        Some(Import {
            source: declaration.source.value.as_str(),
            imported,
        })
    }

    pub fn const_of(&self, symbol: SymbolId) -> Option<&'a Expression<'a>> {
        let AstKind::VariableDeclarator(declarator) =
            self.semantic.symbol_declaration(symbol).kind()
        else {
            return None;
        };
        let BindingPattern::BindingIdentifier(binding) = &declarator.id else {
            return None;
        };
        (declarator.kind == VariableDeclarationKind::Const
            && binding.symbol_id.get() == Some(symbol))
        .then_some(declarator.init.as_ref())
        .flatten()
    }

    pub fn const_init(&self, ident: &IdentifierReference<'a>) -> Option<&'a Expression<'a>> {
        self.const_of(self.symbol(ident)?)
    }

    pub fn export(&self, name: &str) -> Option<Export<'a>> {
        self.exports
            .iter()
            .find(|(exported, _)| *exported == name)
            .map(|(_, export)| *export)
    }

    fn collect_exports(&self) -> Vec<(&'a str, Export<'a>)> {
        let mut exports = Vec::new();
        for statement in &self.program.body {
            match statement {
                Statement::ExportNamedDeclaration(export) => {
                    if let Some(Declaration::VariableDeclaration(declaration)) = &export.declaration
                    {
                        for declarator in &declaration.declarations {
                            if let BindingPattern::BindingIdentifier(binding) = &declarator.id
                                && let Some(symbol) = binding.symbol_id.get()
                            {
                                exports.push((binding.name.as_str(), Export::Local(symbol)));
                            }
                        }
                    }
                    for specifier in &export.specifiers {
                        let exported = specifier.exported.name().as_str();
                        if let Some(source) = &export.source {
                            exports.push((
                                exported,
                                Export::From {
                                    source: source.value.as_str(),
                                    name: specifier.local.name().as_str(),
                                },
                            ));
                        } else if let ModuleExportName::IdentifierReference(local) =
                            &specifier.local
                            && let Some(symbol) = self.symbol(local)
                        {
                            exports.push((exported, Export::Local(symbol)));
                        }
                    }
                }
                Statement::ExportDefaultDeclaration(export) => {
                    if let Some(expression) = export.declaration.as_expression() {
                        exports.push(("default", Export::Expr(expression)));
                    }
                }
                _ => {}
            }
        }
        exports
    }
}
