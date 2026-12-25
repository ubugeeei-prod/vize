//! Original primitive annotation spellings and literal initializer AST kinds.
//!
//! These are syntax observations. Assignability and diagnostics belong to the
//! consumer; an unmodeled initializer retains its original outside range.
use super::{
    AuthoredProgram,
    declarations::{DeclarationSyntaxError, ScriptDeclarations},
};
use oxc_ast::ast::{
    BindingPattern, Declaration, Expression, Statement, TSType, VariableDeclaration,
    VariableDeclarationKind, VariableDeclarator,
};
use oxc_span::GetSpan;
use vize_shared_lib::{SourceBlock, Span};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrimitiveSyntax {
    Boolean,
    Number,
    String,
}

impl PrimitiveSyntax {
    fn keyword(self) -> &'static str {
        match self {
            Self::Boolean => "boolean",
            Self::Number => "number",
            Self::String => "string",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptRefusal {
    Grammar,
    Parse(DeclarationSyntaxError),
    DiagnosticDirective,
}

/// The initializer view and its public query consumer share syntax refusals.
pub use ScriptRefusal as InitializerSyntaxError;

/// Byte ranges and grammar tags from one original simple binding.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LiteralInitializer {
    pub binding: Span,
    pub kind: VariableDeclarationKind,
    pub exported: bool,
    pub annotation: Span,
    pub initializer: Span,
    pub annotation_kind: PrimitiveSyntax,
    pub literal_kind: PrimitiveSyntax,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InitializerSlot {
    Literal(LiteralInitializer),
    Outside(Span),
}

/// Borrow the original syntax, source frame, requested grammar and diagnostics.
pub struct LiteralInitializers<'p, 'a> {
    original: &'p AuthoredProgram<'a>,
}

impl<'p, 'a> LiteralInitializers<'p, 'a> {
    pub fn new(original: &'p AuthoredProgram<'a>) -> Result<Self, InitializerSyntaxError> {
        let ty = original.source_type();
        if !ty.is_typescript() || ty.is_typescript_definition() {
            return Err(InitializerSyntaxError::Grammar);
        }
        ScriptDeclarations::new(original).map_err(InitializerSyntaxError::Parse)?;
        let source = original.block().source();
        if original.parsed().program.comments.iter().any(|c| {
            source
                .get(c.span.start as usize..c.span.end as usize)
                .is_some_and(|s| {
                    s.as_bytes()
                        .windows(4)
                        .any(|part| part.eq_ignore_ascii_case(b"@ts-"))
                })
        }) {
            return Err(InitializerSyntaxError::DiagnosticDirective);
        }
        Ok(Self { original })
    }

    pub fn original(&self) -> &'p AuthoredProgram<'a> {
        self.original
    }

    /// Stream every nonempty statement/declarator slot in original source order.
    pub fn visit(&self, mut report: impl FnMut(InitializerSlot)) {
        let block = self.original.block();
        self.inputs(|input| match input {
            Input::Variable(decl, exported) => {
                let row = observe(block, decl, exported).map_or_else(
                    || InitializerSlot::Outside(absolute(block, decl.span)),
                    InitializerSlot::Literal,
                );
                report(row);
            }
            Input::Outside(span) => report(InitializerSlot::Outside(absolute(block, span))),
        });
    }

    fn inputs(&self, mut visit: impl FnMut(Input<'p, 'a>)) {
        for statement in &self.original.parsed().program.body {
            let decl = match statement {
                Statement::VariableDeclaration(d) => Some(d.as_ref()),
                Statement::ExportNamedDeclaration(named) => match &named.declaration {
                    Some(Declaration::VariableDeclaration(d)) if !named.export_kind.is_type() => {
                        Some(d.as_ref())
                    }
                    _ => None,
                },
                Statement::EmptyStatement(_) => continue,
                _ => None,
            };
            if let Some(VariableDeclaration {
                declarations,
                declare: false,
                ..
            }) = decl
            {
                for variable in declarations {
                    visit(Input::Variable(
                        variable,
                        matches!(statement, Statement::ExportNamedDeclaration(_)),
                    ));
                }
            } else {
                visit(Input::Outside(statement.span()));
            }
        }
    }
}

enum Input<'p, 'a> {
    Variable(&'p VariableDeclarator<'a>, bool),
    Outside(oxc_span::Span),
}

fn absolute(block: SourceBlock<'_>, span: oxc_span::Span) -> Span {
    Span::new(block.start() + span.start, block.start() + span.end)
}

fn observe(
    block: SourceBlock<'_>,
    decl: &VariableDeclarator<'_>,
    exported: bool,
) -> Option<LiteralInitializer> {
    if decl.definite
        || !matches!(
            decl.kind,
            VariableDeclarationKind::Const
                | VariableDeclarationKind::Let
                | VariableDeclarationKind::Var
        )
    {
        return None;
    }
    let BindingPattern::BindingIdentifier(id) = &decl.id else {
        return None;
    };
    let annotation = &decl.type_annotation.as_ref()?.type_annotation;
    let init = decl.init.as_ref()?;
    let annotation_kind = match annotation {
        TSType::TSBooleanKeyword(_) => PrimitiveSyntax::Boolean,
        TSType::TSNumberKeyword(_) => PrimitiveSyntax::Number,
        TSType::TSStringKeyword(_) => PrimitiveSyntax::String,
        _ => return None,
    };
    if absolute(block, annotation.span()).slice(block.root_source()) != annotation_kind.keyword() {
        return None;
    }
    let literal_kind = match init {
        Expression::BooleanLiteral(_) => PrimitiveSyntax::Boolean,
        Expression::NumericLiteral(_) => PrimitiveSyntax::Number,
        Expression::StringLiteral(_) => PrimitiveSyntax::String,
        _ => return None,
    };
    Some(LiteralInitializer {
        kind: decl.kind,
        exported,
        binding: absolute(block, id.span),
        annotation: absolute(block, annotation.span()),
        initializer: absolute(block, init.span()),
        annotation_kind,
        literal_kind,
    })
}

#[cfg(test)]
mod tests;
