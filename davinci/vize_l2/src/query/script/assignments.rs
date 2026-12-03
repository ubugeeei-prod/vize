//! Per-initializer judgments for explicit primitive annotations. Every skipped
//! statement or declarator has an original span. No judgment for a missing
//! initializer, a type alias, a recovered parse or an unmodeled expression.
use super::DeclarationSyntaxError;
use alloc::vec::Vec;
use oxc_ast::ast::{BindingPattern, Expression, TSType, VariableDeclarationKind};
use oxc_span::GetSpan;
use vize_l0::{SourceBlock, Span};
use vize_l1::embed::authored_program::{
    AuthoredProgram,
    initializers::{InitializerSlot, InitializerSyntaxError, LiteralInitializers, PrimitiveSyntax},
};

mod relation;
pub use relation::{Primitive, Verdict};
mod verify;
pub use verify::{AssignmentError, CheckedAssignments};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptRefusal {
    Grammar,
    Parse(DeclarationSyntaxError),
    DiagnosticDirective,
}

/// The concrete initializer and declared type of one original binding.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Assignment {
    pub binding: Span,
    pub kind: VariableDeclarationKind,
    pub exported: bool,
    pub annotation: Span,
    pub initializer: Span,
    pub expected: Primitive,
    pub actual: Primitive,
    pub verdict: Verdict,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Row {
    Assignment(Assignment),
    Outside(Span),
}

pub struct LiteralAssignments<'p, 'a> {
    syntax: LiteralInitializers<'p, 'a>,
}

impl<'p, 'a> LiteralAssignments<'p, 'a> {
    pub fn new(original: &'p AuthoredProgram<'a>) -> Result<Self, ScriptRefusal> {
        LiteralInitializers::new(original)
            .map(|syntax| Self { syntax })
            .map_err(|error| match error {
                InitializerSyntaxError::Grammar => ScriptRefusal::Grammar,
                InitializerSyntaxError::Parse(error) => ScriptRefusal::Parse(error),
                InitializerSyntaxError::DiagnosticDirective => ScriptRefusal::DiagnosticDirective,
            })
    }

    pub fn original(&self) -> &'p AuthoredProgram<'a> {
        self.syntax.original()
    }

    /// Stream local outcomes. A compiler or linter can consume the name and
    /// both original ranges in the same pass.
    pub fn visit(&self, mut report: impl FnMut(Row)) {
        self.syntax.visit(|slot| {
            report(match slot {
                InitializerSlot::Literal(row) => {
                    let expected = primitive(row.annotation_kind);
                    let actual = primitive(row.literal_kind);
                    Row::Assignment(Assignment {
                        binding: row.binding,
                        kind: row.kind,
                        exported: row.exported,
                        annotation: row.annotation,
                        initializer: row.initializer,
                        expected,
                        actual,
                        verdict: expected.accepts(actual),
                    })
                }
                InitializerSlot::Outside(span) => Row::Outside(span),
            })
        });
    }

    pub fn prove(&self) -> Vec<Row> {
        let mut rows = Vec::new();
        self.visit(|row| rows.push(row));
        rows
    }
}

fn primitive(kind: PrimitiveSyntax) -> Primitive {
    match kind {
        PrimitiveSyntax::Boolean => Primitive::Boolean,
        PrimitiveSyntax::Number => Primitive::Number,
        PrimitiveSyntax::String => Primitive::String,
    }
}

fn absolute(block: SourceBlock<'_>, span: oxc_span::Span) -> Span {
    // The parse borrowed exactly this checked SourceBlock. Each AST range is
    // within it and the root was admitted into the shared 32-bit source space.
    Span::new(block.start() + span.start, block.start() + span.end)
}

#[cfg(test)]
mod tests;

#[cfg(feature = "recovered-literal-prefix")]
pub mod prefix;
