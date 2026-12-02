//! Source-only JavaScript setup custody from the genuine whole native owner.

use crate::native_file::{NativeScriptObservation, NativeSfc, NativeSfcObservation};
use vize_l1::{
    container::vue::ScriptRole,
    embed::{
        authored_program::declarations::{
            AdmittedDeclarationError, AdmittedScriptDeclarations, ScriptDeclarationKind,
        },
        syntax::EmbedSyntax,
    },
};
use vize_l2::{
    analysis::script_context::{ScriptContextBinding, ScriptContextSource},
    file::ScriptUnit,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeScriptContextError {
    WholeSourceNotAdmitted,
    MissingSetup,
    Membership,
    NonJavaScript,
    NonModule,
    Jsx,
    Declaration(AdmittedDeclarationError),
}

/// Original whole source, actual setup syntax and its real File unit stay joined.
/// This view does not grant setup exposure/emission eligibility, effective
/// JSDoc types, initializer widening or project checking-policy authority.
/// Unsupported/incomplete whole observations remain owning refusals.
///
/// ```compile_fail,E0451
/// use vize_l1_to_l2::{native_file::{NativeSfc, NativeScriptObservation}, original_script_context::AdmittedJavaScriptContext};
/// use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
/// fn forge<'p, 'a>(native: NativeSfc<'p, 'a>, selected: &'p NativeScriptObservation<'a>,
///     declarations: AdmittedScriptDeclarations<'p, 'a>, unit: &'p vize_l2::file::ScriptUnit)
///     -> AdmittedJavaScriptContext<'p, 'a> {
///     AdmittedJavaScriptContext { native, selected, declarations, unit }
/// }
/// ```
///
/// The complete original observation stays alive for the returned context.
/// ```compile_fail,E0515
/// use vize_l1_to_l2::{native_file::NativeSfcObservation, original_script_context::AdmittedJavaScriptContext};
/// fn escape<'a>(owner: NativeSfcObservation<'a>) -> AdmittedJavaScriptContext<'a, 'a> {
///     AdmittedJavaScriptContext::from_observation(&owner).unwrap()
/// }
/// ```
pub struct AdmittedJavaScriptContext<'p, 'a> {
    native: NativeSfc<'p, 'a>,
    selected: &'p NativeScriptObservation<'a>,
    declarations: AdmittedScriptDeclarations<'p, 'a>,
    unit: &'p ScriptUnit,
}

impl<'p, 'a> AdmittedJavaScriptContext<'p, 'a> {
    /// The caller supplies the genuine observation, never a replacement parse,
    /// source, selection, unit or File. Every refusal leaves it untouched.
    pub fn from_observation(
        owner: &'p NativeSfcObservation<'a>,
    ) -> Result<Self, NativeScriptContextError> {
        let native = owner
            .admitted()
            .ok_or(NativeScriptContextError::WholeSourceNotAdmitted)?;
        let receipt = native
            .file()
            .setup()
            .ok_or(NativeScriptContextError::MissingSetup)?;
        let selected = owner
            .scripts()
            .iter()
            .find(|script| script.role() == ScriptRole::Setup)
            .ok_or(NativeScriptContextError::MissingSetup)?;
        if selected.unit() != Some(receipt.unit()) || selected.block().span() != receipt.span() {
            return Err(NativeScriptContextError::Membership);
        }
        let unit = native
            .file()
            .l2ir()
            .units()
            .iter()
            .find(|unit| unit.id == receipt.unit())
            .ok_or(NativeScriptContextError::Membership)?;
        if unit.scope != receipt.scope()
            || unit.span != receipt.span()
            || unit.profile != receipt.profile()
        {
            return Err(NativeScriptContextError::Membership);
        }
        let original = selected
            .syntax()
            .ok_or(NativeScriptContextError::Membership)?;
        let declarations = AdmittedScriptDeclarations::new(original, selected.block())
            .map_err(NativeScriptContextError::Declaration)?;
        for grammar in [original.source_type(), declarations.program().source_type] {
            if !grammar.is_javascript() {
                return Err(NativeScriptContextError::NonJavaScript);
            }
            if !grammar.is_module() {
                return Err(NativeScriptContextError::NonModule);
            }
            if grammar.is_jsx() {
                return Err(NativeScriptContextError::Jsx);
            }
        }
        Ok(Self {
            native,
            selected,
            declarations,
            unit,
        })
    }

    #[must_use]
    pub fn observation(&self) -> &'p NativeSfcObservation<'a> {
        self.native.observation()
    }

    #[must_use]
    pub fn original(&self) -> &'p EmbedSyntax<'a> {
        self.declarations.original()
    }

    #[must_use]
    pub fn unit_record(&self) -> &'p ScriptUnit {
        self.unit
    }

    #[must_use]
    pub fn container_index(&self) -> usize {
        self.selected.container_index()
    }

    #[must_use]
    pub fn source(&self) -> ScriptContextSource<'a> {
        ScriptContextSource {
            block: self.declarations.block(),
        }
    }

    /// Source syntax only. Imports and template exposure need separate queries.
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
