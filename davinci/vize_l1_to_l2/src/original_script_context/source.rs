//! Original parser-source custody, independent of semantic File admission.

use crate::native_file::NativeSfcObservation;
use vize_l1::{
    container::vue::ScriptRole,
    embed::{
        authored_program::declarations::{
            AdmittedDeclarationError, AdmittedScriptDeclarations, ScriptDeclarationKind,
        },
        syntax::{EmbedSyntax, ProgramOptions},
    },
};
use vize_l2::analysis::script_context::{ScriptContextBinding, ScriptContextSource};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OriginalJavaScriptSetupError {
    DescriptorNotAdmitted,
    MissingSetup,
    MissingObservation,
    MissingSyntax,
    Frame,
    Profile,
    NonJavaScript,
    NonModule,
    Jsx,
    EmptySetup,
    Declaration(AdmittedDeclarationError),
}

/// The original declared setup and its actual retained JavaScript observation.
///
/// This is source/checker-input provenance only. It provides no File, unit,
/// scope, template exposure, emitted component, inferred type or checking policy.
/// A semantic File refusal remains unchanged and cannot be promoted through
/// this view. Neither a raw Program nor a replacement source/parse is supplied.
///
/// ```compile_fail,E0451
/// use vize_l1_to_l2::{native_file::NativeSfcObservation, original_script_context::OriginalJavaScriptSetup};
/// use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
/// fn forge<'p, 'a>(owner: &'p NativeSfcObservation<'a>, declarations: AdmittedScriptDeclarations<'p, 'a>)
///     -> OriginalJavaScriptSetup<'p, 'a> {
///     OriginalJavaScriptSetup { owner, declarations, container_index: 0 }
/// }
/// ```
///
/// An original syntax borrow cannot outlive the normally retained observation.
/// ```compile_fail,E0515
/// use vize_l1_to_l2::{native_file::NativeSfcObservation, original_script_context::OriginalJavaScriptSetup};
/// fn escape<'a>(owner: NativeSfcObservation<'a>) -> OriginalJavaScriptSetup<'a, 'a> {
///     OriginalJavaScriptSetup::from_observation(&owner).unwrap()
/// }
/// ```
pub struct OriginalJavaScriptSetup<'p, 'a> {
    owner: &'p NativeSfcObservation<'a>,
    declarations: AdmittedScriptDeclarations<'p, 'a>,
    container_index: usize,
}

impl<'p, 'a> OriginalJavaScriptSetup<'p, 'a> {
    pub fn from_observation(
        owner: &'p NativeSfcObservation<'a>,
    ) -> Result<Self, OriginalJavaScriptSetupError> {
        use OriginalJavaScriptSetupError as Error;
        let descriptor = owner
            .l1ir()
            .admitted()
            .map_err(|_| Error::DescriptorNotAdmitted)?;
        let selected = descriptor.setup().ok_or(Error::MissingSetup)?;
        let mut candidates = owner.scripts().iter().filter(|script| {
            script.container_index() == selected.container_index()
                && script.role() == ScriptRole::Setup
        });
        let actual = candidates.next().ok_or(Error::MissingObservation)?;
        if candidates.next().is_some()
            || actual.role() != selected.role()
            || actual.lang() != selected.lang()
        {
            return Err(Error::Frame);
        }
        let block = selected.block();
        if actual.block().span() != block.span()
            || !core::ptr::eq(actual.block().source(), block.source())
            || !core::ptr::eq(actual.block().root_source(), block.root_source())
            || !core::ptr::eq(block.root_source(), owner.l1ir().source())
        {
            return Err(Error::Frame);
        }
        let original = actual.syntax().ok_or(Error::MissingSyntax)?;
        if original.source_type() != ProgramOptions::module(selected.lang()).source_type() {
            return Err(Error::Profile);
        }
        let declarations =
            AdmittedScriptDeclarations::new(original, block).map_err(Error::Declaration)?;
        let program = declarations.program();
        for grammar in [original.source_type(), program.source_type] {
            if !grammar.is_javascript() {
                return Err(Error::NonJavaScript);
            }
            if !grammar.is_module() {
                return Err(Error::NonModule);
            }
            if grammar.is_jsx() {
                return Err(Error::Jsx);
            }
        }
        if program.body.is_empty()
            && program.comments.is_empty()
            && program.directives.is_empty()
            && program.hashbang.is_none()
        {
            return Err(Error::EmptySetup);
        }
        Ok(Self {
            owner,
            declarations,
            container_index: selected.container_index(),
        })
    }

    /// Identity of the actual retained source observation, including shared bytes.
    #[must_use]
    pub fn belongs_to(&self, owner: &NativeSfcObservation<'a>) -> bool {
        core::ptr::eq(self.owner, owner)
    }

    #[must_use]
    pub fn original(&self) -> &'p EmbedSyntax<'a> {
        self.declarations.original()
    }

    #[must_use]
    pub fn source(&self) -> ScriptContextSource<'a> {
        ScriptContextSource {
            block: self.declarations.block(),
        }
    }

    /// The declared source block index, never a semantic ScriptUnitId.
    #[must_use]
    pub fn container_index(&self) -> usize {
        self.container_index
    }

    pub fn visit_bindings(&self, mut visit: impl FnMut(ScriptContextBinding<'a>)) {
        self.declarations.visit(|row| {
            if matches!(
                row.kind,
                ScriptDeclarationKind::Import { type_only: false }
                    | ScriptDeclarationKind::Variable(_)
                    | ScriptDeclarationKind::Function
                    | ScriptDeclarationKind::Class
            ) {
                visit(ScriptContextBinding {
                    name: row.name,
                    span: row.span,
                });
            }
        });
    }
}

#[cfg(test)]
mod tests;
