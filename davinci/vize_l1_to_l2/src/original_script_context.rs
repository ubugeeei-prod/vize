//! Original JavaScript syntax for explicit context-preserving projections.
//!
//! Copying JavaScript into a TypeScript source changes JSDoc and initializer
//! inference. This view retains the actual JavaScript Program, comments and
//! source frame; it neither infers a type nor reparses generated text. Project
//! checking policy, semantic validity and template exposure remain separate
//! demands. No compiler or tooling default enables this view.

use vize_l0::SourceBlock;
use vize_l1::embed::authored_program::AuthoredProgram;
use vize_l2::analysis::script_context::{ScriptContextBinding, ScriptContextSource};
use vize_l2::query::script::{DeclarationSyntaxError, ScriptDeclarationKind, ScriptDeclarations};

mod admitted;
pub use admitted::{AdmittedJavaScriptContext, NativeScriptContextError};
mod source;
pub use source::{OriginalJavaScriptSetup, OriginalJavaScriptSetupError};

/// Why an original script cannot provide the requested JavaScript context.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptContextError {
    ForeignSource,
    NonJavaScript,
    NonModule,
    Jsx,
    Flow,
    Panicked,
    Recovered,
}

/// Borrow a clean original JavaScript module without granting type authority.
/// Parser recovery and the original observation survive every refusal.
pub struct OriginalJavaScriptContext<'p, 'a> {
    declarations: ScriptDeclarations<'p, 'a>,
}

impl<'p, 'a> OriginalJavaScriptContext<'p, 'a> {
    /// Match both source-frame identity and the requested/resolved grammar.
    /// Equal text from a different authored root is not the same observation.
    pub fn new(
        original: &'p AuthoredProgram<'a>,
        expected: SourceBlock<'a>,
    ) -> Result<Self, ScriptContextError> {
        let actual = original.block();
        if actual.span() != expected.span()
            || !core::ptr::eq(actual.source(), expected.source())
            || !core::ptr::eq(actual.root_source(), expected.root_source())
            || !core::ptr::eq(original.parsed().program.source_text, actual.source())
        {
            return Err(ScriptContextError::ForeignSource);
        }
        for grammar in [
            original.source_type(),
            original.parsed().program.source_type,
        ] {
            if !grammar.is_javascript() {
                return Err(ScriptContextError::NonJavaScript);
            }
            if !grammar.is_module() {
                return Err(ScriptContextError::NonModule);
            }
            if grammar.is_jsx() {
                return Err(ScriptContextError::Jsx);
            }
        }
        if original.parsed().is_flow_language {
            return Err(ScriptContextError::Flow);
        }
        let declarations = ScriptDeclarations::new(original).map_err(|error| match error {
            DeclarationSyntaxError::Panicked => ScriptContextError::Panicked,
            DeclarationSyntaxError::Recovered => ScriptContextError::Recovered,
        })?;
        Ok(Self { declarations })
    }

    /// The same original AST, comments, diagnostics and parser profile.
    #[must_use]
    pub fn original(&self) -> &'p AuthoredProgram<'a> {
        self.declarations.original()
    }

    #[must_use]
    pub fn source(&self) -> ScriptContextSource<'a> {
        ScriptContextSource {
            block: self.declarations.block(),
        }
    }

    /// Direct value-capable syntax in authored order; no nested names or
    /// re-exports. Import resolution and duplicate-name policy stay external.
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
