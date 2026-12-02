//! Direct declarations borrowed from the actual retained compiler observation.

use super::{ScriptDeclaration, visit_program};
use crate::embed::{
    Shape,
    syntax::{EmbedHole, EmbedSyntax},
};
use oxc_ast::ast::{Program, Statement};
use oxc_parser::{AdmittedProgram, ParseOptions};
use vize_l0::SourceBlock;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdmittedDeclarationError {
    NotProgram,
    Hole(EmbedHole),
    Diagnostics,
    NotAdmitted,
    DecodedSource,
    ForeignSource,
    Profile,
    ParserOptions,
}

/// The actual source owner and parser admission stay borrowed together.
/// A raw Program, replacement source or synthetic AuthoredProgram cannot mint
/// this view. It carries syntax only, without semantic or checking-policy facts.
///
/// ```compile_fail,E0451
/// use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
/// fn forge<'p, 'a>(original: &'p vize_l1::embed::syntax::EmbedSyntax<'a>,
///     admitted: oxc_parser::AdmittedProgram<'p, 'a>, block: vize_l0::SourceBlock<'a>)
///     -> AdmittedScriptDeclarations<'p, 'a> {
///     AdmittedScriptDeclarations { original, admitted, block }
/// }
/// ```
///
/// The source owner cannot be dropped while its declaration view is live.
/// ```compile_fail,E0505
/// use vize_l0::SourceBlock;
/// use vize_l1::embed::{syntax::EmbedSyntax, authored_program::declarations::AdmittedScriptDeclarations};
/// fn discard<'a>(owner: EmbedSyntax<'a>, block: SourceBlock<'a>) {
///     let view = AdmittedScriptDeclarations::new(&owner, block).unwrap();
///     drop(owner);
///     let _ = view.program();
/// }
/// ```
///
/// The short owner borrow cannot become an arena-lifetime Program reference.
/// ```compile_fail
/// use oxc_ast::ast::Program;
/// use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
/// fn lengthen<'p, 'a>(view: AdmittedScriptDeclarations<'p, 'a>) -> &'a Program<'a> {
///     view.program()
/// }
/// ```
pub struct AdmittedScriptDeclarations<'p, 'a> {
    original: &'p EmbedSyntax<'a>,
    admitted: AdmittedProgram<'p, 'a>,
    block: SourceBlock<'a>,
}

impl<'p, 'a> AdmittedScriptDeclarations<'p, 'a> {
    pub fn new(
        original: &'p EmbedSyntax<'a>,
        block: SourceBlock<'a>,
    ) -> Result<Self, AdmittedDeclarationError> {
        if original.grammar().shape != Shape::Program {
            return Err(AdmittedDeclarationError::NotProgram);
        }
        if let Some(hole) = original.hole() {
            return Err(AdmittedDeclarationError::Hole(hole));
        }
        if original.diagnostics().next().is_some() {
            return Err(AdmittedDeclarationError::Diagnostics);
        }
        let source = original.source();
        if source.decode_map().is_some() {
            return Err(AdmittedDeclarationError::DecodedSource);
        }
        if source.span() != block.span()
            || !core::ptr::eq(source.text(), block.source())
            || !core::ptr::eq(source.authored_root(), block.root_source())
        {
            return Err(AdmittedDeclarationError::ForeignSource);
        }
        let admitted = original
            .admitted_program()
            .ok_or(AdmittedDeclarationError::NotAdmitted)?;
        if !core::ptr::eq(admitted.source(), block.source())
            || !core::ptr::eq(admitted.program().source_text, block.source())
        {
            return Err(AdmittedDeclarationError::ForeignSource);
        }
        if admitted.source_type() != original.source_type() {
            return Err(AdmittedDeclarationError::Profile);
        }
        if admitted.options() != ParseOptions::default() {
            return Err(AdmittedDeclarationError::ParserOptions);
        }
        Ok(Self {
            original,
            admitted,
            block,
        })
    }

    #[must_use]
    pub fn original(&self) -> &'p EmbedSyntax<'a> {
        self.original
    }

    #[must_use]
    pub fn program(&self) -> &'p Program<'a> {
        self.admitted.program()
    }

    #[must_use]
    pub fn block(&self) -> SourceBlock<'a> {
        self.block
    }

    pub fn visit(&self, report: impl FnMut(ScriptDeclaration<'a>)) {
        self.visit_with_statements(report, |_| {});
    }

    pub fn visit_with_statements(
        &self,
        report: impl FnMut(ScriptDeclaration<'a>),
        observe: impl FnMut(&'p Statement<'a>),
    ) {
        visit_program(self.program(), self.block.start(), report, observe);
    }
}

#[cfg(test)]
mod tests;
