//! Only genuine L1 declaration views can enter the shared type observer.
use oxc_ast::ast::Statement;
use oxc_span::SourceType;
use vize_l0::SourceBlock;
use vize_l1::embed::authored_program::declarations::{
    AdmittedScriptDeclarations, ScriptDeclaration, ScriptDeclarations,
};

pub(super) enum DeclarationInput<'p, 'a> {
    Authored(ScriptDeclarations<'p, 'a>),
    Admitted(AdmittedScriptDeclarations<'p, 'a>),
}
impl<'p, 'a> DeclarationInput<'p, 'a> {
    pub(super) fn block(&self) -> SourceBlock<'a> {
        match self {
            Self::Authored(view) => view.block(),
            Self::Admitted(view) => view.block(),
        }
    }
    pub(super) fn requested_profile(&self) -> SourceType {
        match self {
            Self::Authored(view) => view.original().source_type(),
            Self::Admitted(view) => view.original().source_type(),
        }
    }
    pub(super) fn resolved_profile(&self) -> SourceType {
        match self {
            Self::Authored(view) => view.original().parsed().program.source_type,
            Self::Admitted(view) => view.program().source_type,
        }
    }
    pub(super) fn visit_with_statements(
        &self,
        report: impl FnMut(ScriptDeclaration<'a>),
        observe: impl FnMut(&'p Statement<'a>),
    ) {
        match self {
            Self::Authored(view) => view.visit_with_statements(report, observe),
            Self::Admitted(view) => view.visit_with_statements(report, observe),
        }
    }
}
