//! Original ordinary/setup Programs feed one ordered module observation.
//! This syntax carrier preserves semantic File refusal and grants no checking,
//! emitter, module-loading, snapshot-version or import-completeness authority.
use super::{DeclarationInput, ObservationParts, OriginalTypeDeclarations};
use crate::{native_file::NativeSfcObservation, script_type_module::ModuleObservation};
use alloc::{sync::Arc, vec::Vec};
use oxc_span::SourceType;
use vize_l0::{CompactString, FxHashSet, SourceBlock, Span};
use vize_l1::{
    container::vue::ScriptRole,
    embed::{
        authored_program::declarations::{AdmittedDeclarationError, AdmittedScriptDeclarations},
        syntax::EmbedSyntax,
    },
};
use vize_l2::analysis::{
    type_contracts::{TypeDeclarationSyntax, TypeScopeBinding},
    type_world::TypeModule,
};
mod retained;
pub use retained::{RetainedSfcTypeBlock, RetainedSfcTypeModule};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SfcTypeModuleError {
    Descriptor,
    Membership,
    MissingOriginal {
        container_index: usize,
    },
    AmbiguousOriginal {
        container_index: usize,
    },
    Input {
        container_index: usize,
        error: AdmittedDeclarationError,
    },
}

/// Opaque facts from one actual selected Program and its original file frame.
pub struct OriginalSfcTypeBlock<'o, 'a> {
    original: &'o EmbedSyntax<'a>,
    block: SourceBlock<'a>,
    role: ScriptRole,
    container_index: usize,
    facts: ObservationParts,
}
impl<'o, 'a> OriginalSfcTypeBlock<'o, 'a> {
    pub fn original(&self) -> &'o EmbedSyntax<'a> {
        self.original
    }
    pub fn block(&self) -> SourceBlock<'a> {
        self.block
    }
    pub fn role(&self) -> ScriptRole {
        self.role
    }
    pub fn container_index(&self) -> usize {
        self.container_index
    }
    pub fn requested_profile(&self) -> SourceType {
        self.facts.requested_profile
    }
    pub fn resolved_profile(&self) -> SourceType {
        self.facts.resolved_profile
    }
    pub fn declarations(&self) -> &[TypeDeclarationSyntax] {
        &self.facts.declarations
    }
    pub fn scope_bindings(&self) -> &[TypeScopeBinding] {
        &self.facts.scope_bindings
    }
    pub fn scope_issues(&self) -> &[Span] {
        &self.facts.scope_issues
    }
    pub fn text(&self, span: Span) -> Option<&str> {
        let start = span.start.checked_sub(self.facts.block_span.start)?;
        let end = span.end.checked_sub(self.facts.block_span.start)?;
        self.facts.source.get(start as usize..end as usize)
    }
}

/// One owner-bound syntax module, observed ordinary then setup, without
/// concatenating, reparsing or walking either Program head a second time.
/// Each original block is copied once for neutral text queries. Raw bodies,
/// cooked keys and compatibility maps still allocate separately; Arc sharing
/// applies only to the final module rows and is not a zero-copy claim.
pub struct OriginalSfcTypeModule<'o, 'a> {
    owner: &'o NativeSfcObservation<'a>,
    blocks: Vec<OriginalSfcTypeBlock<'o, 'a>>,
    rows: Arc<TypeModule>,
    needed_imports: FxHashSet<CompactString>,
}
impl<'o, 'a> OriginalSfcTypeModule<'o, 'a> {
    pub fn observe(owner: &'o NativeSfcObservation<'a>) -> Result<Self, SfcTypeModuleError> {
        let descriptor = owner
            .l1ir()
            .admitted()
            .map_err(|_| SfcTypeModuleError::Descriptor)?;
        let mut module = ModuleObservation::new("", true);
        let mut blocks = Vec::new();
        for selected in [descriptor.ordinary(), descriptor.setup()]
            .into_iter()
            .flatten()
        {
            let index = selected.container_index();
            let mut matches = owner
                .scripts()
                .iter()
                .filter(|script| script.container_index() == index);
            let script = matches.next().ok_or(SfcTypeModuleError::MissingOriginal {
                container_index: index,
            })?;
            if matches.next().is_some() {
                return Err(SfcTypeModuleError::AmbiguousOriginal {
                    container_index: index,
                });
            }
            if script.role() != selected.role()
                || script.lang() != selected.lang()
                || script.block().span() != selected.block().span()
                || !core::ptr::eq(script.block().source(), selected.block().source())
                || !core::ptr::eq(script.block().root_source(), selected.source())
            {
                return Err(SfcTypeModuleError::Membership);
            }
            let original = script.syntax().ok_or(SfcTypeModuleError::MissingOriginal {
                container_index: index,
            })?;
            let heads =
                AdmittedScriptDeclarations::new(original, selected.block()).map_err(|error| {
                    SfcTypeModuleError::Input {
                        container_index: index,
                        error,
                    }
                })?;
            let facts = OriginalTypeDeclarations::observe_parts(
                DeclarationInput::Admitted(heads),
                &mut module,
            );
            blocks.push(OriginalSfcTypeBlock {
                original,
                block: selected.block(),
                role: selected.role(),
                container_index: index,
                facts,
            });
        }
        if owner.scripts().len() != blocks.len() {
            return Err(SfcTypeModuleError::Membership);
        }
        let (rows, needed_imports) = module.finish();
        Ok(Self {
            owner,
            blocks,
            rows: Arc::new(rows),
            needed_imports,
        })
    }
    pub fn owner(&self) -> &'o NativeSfcObservation<'a> {
        self.owner
    }
    pub fn blocks(&self) -> &[OriginalSfcTypeBlock<'o, 'a>] {
        &self.blocks
    }
    /// Public COW projection only. Its later mutations cannot replace the
    /// original blocks or create another native carrier.
    pub fn compatibility_rows(&self) -> Arc<TypeModule> {
        Arc::clone(&self.rows)
    }
    pub fn needed_imports(&self) -> &FxHashSet<CompactString> {
        &self.needed_imports
    }
}

#[cfg(test)]
mod tests;
