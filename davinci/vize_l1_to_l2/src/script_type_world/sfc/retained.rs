//! A private immutable Rc keeps the exact original SFC observations alive.
//! No self-reference, raw pointer certificate or mutable row table is stored.
use super::{OriginalSfcTypeModule, SfcTypeModuleError};
use crate::{native_file::NativeSfcObservation, script_type_world::ObservationParts};
use alloc::{rc::Rc, sync::Arc, vec::Vec};
use oxc_span::SourceType;
use vize_l0::{CompactString, FxHashSet, SourceBlock, Span};
use vize_l1::{container::vue::ScriptRole, embed::syntax::EmbedSyntax};
use vize_l2::analysis::{
    type_contracts::{TypeDeclarationSyntax, TypeScopeBinding},
    type_world::TypeModule,
};

struct Block<'a> {
    block: SourceBlock<'a>,
    role: ScriptRole,
    container_index: usize,
    facts: ObservationParts,
}
/// Owns the actual original observation without borrowing its own fields.
/// Producing the block rows reuses the same one-head-walk SFC observer; moving
/// those owned rows into this carrier performs no parse or AST walk.
pub struct RetainedSfcTypeModule<'a> {
    owner: Rc<NativeSfcObservation<'a>>,
    blocks: Vec<Block<'a>>,
    rows: Arc<TypeModule>,
    needed_imports: FxHashSet<CompactString>,
}
impl<'a> RetainedSfcTypeModule<'a> {
    pub fn observe(owner: Rc<NativeSfcObservation<'a>>) -> Result<Self, SfcTypeModuleError> {
        let observed = OriginalSfcTypeModule::observe(&owner)?;
        let blocks = observed
            .blocks
            .into_iter()
            .map(|block| Block {
                block: block.block,
                role: block.role,
                container_index: block.container_index,
                facts: block.facts,
            })
            .collect();
        let rows = observed.rows;
        let needed_imports = observed.needed_imports;
        Ok(Self {
            owner,
            blocks,
            rows,
            needed_imports,
        })
    }
    pub fn owner(&self) -> &NativeSfcObservation<'a> {
        &self.owner
    }
    pub fn blocks(&self) -> impl ExactSizeIterator<Item = RetainedSfcTypeBlock<'_, 'a>> {
        self.blocks.iter().map(|block| RetainedSfcTypeBlock {
            owner: &self.owner,
            block,
        })
    }
    pub fn compatibility_rows(&self) -> Arc<TypeModule> {
        Arc::clone(&self.rows)
    }
    pub fn needed_imports(&self) -> &FxHashSet<CompactString> {
        &self.needed_imports
    }
}
/// A borrowed view resolves its original syntax from the retained immutable
/// owner. The private constructor cannot join a different owner's facts.
pub struct RetainedSfcTypeBlock<'m, 'a> {
    owner: &'m NativeSfcObservation<'a>,
    block: &'m Block<'a>,
}
impl<'m, 'a> RetainedSfcTypeBlock<'m, 'a> {
    pub fn original(&self) -> Option<&'m EmbedSyntax<'a>> {
        self.owner
            .scripts()
            .iter()
            .find(|script| script.container_index() == self.block.container_index)?
            .syntax()
    }
    pub fn block(&self) -> SourceBlock<'a> {
        self.block.block
    }
    pub fn role(&self) -> ScriptRole {
        self.block.role
    }
    pub fn container_index(&self) -> usize {
        self.block.container_index
    }
    pub fn requested_profile(&self) -> SourceType {
        self.block.facts.requested_profile
    }
    pub fn resolved_profile(&self) -> SourceType {
        self.block.facts.resolved_profile
    }
    pub fn declarations(&self) -> &'m [TypeDeclarationSyntax] {
        &self.block.facts.declarations
    }
    pub fn scope_bindings(&self) -> &'m [TypeScopeBinding] {
        &self.block.facts.scope_bindings
    }
    pub fn scope_issues(&self) -> &'m [Span] {
        &self.block.facts.scope_issues
    }
    pub fn text(&self, span: Span) -> Option<&'m str> {
        let start = span.start.checked_sub(self.block.facts.block_span.start)?;
        let end = span.end.checked_sub(self.block.facts.block_span.start)?;
        self.block.facts.source.get(start as usize..end as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::RetainedSfcTypeModule;
    use crate::native_file::lower_sfc_native;
    use alloc::{rc::Rc, sync::Arc};
    use vize_l0::{
        Allocator,
        config::{VueDialect, VueVersion},
    };
    use vize_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};

    #[test]
    fn retained_sfc_type_rows_keep_the_same_original_owner_after_external_rc_drop() {
        let arena = Allocator::new();
        let source = "<script lang='ts'>interface Base { value: string }</script><script setup lang='ts'>type Props = Base & { local: number }; const state = ref([]);</script>";
        let owner = Rc::new(lower_sfc_native(
            &arena,
            source,
            DescriptorOptions {
                version: VueVersion::V3,
                dialect: VueDialect::Vue,
                template: SurfaceParseOptions::default(),
            },
        ));
        let pointer = Rc::as_ptr(&owner);
        assert!(owner.admitted().is_none());
        let retained = RetainedSfcTypeModule::observe(Rc::clone(&owner)).unwrap();
        assert_eq!(Rc::strong_count(&owner), 2);
        drop(owner);
        assert!(core::ptr::eq(retained.owner(), pointer));
        assert!(retained.owner().admitted().is_none());
        assert_eq!(retained.blocks().len(), 2);
        for block in retained.blocks() {
            let original = retained
                .owner()
                .scripts()
                .iter()
                .find(|script| script.container_index() == block.container_index())
                .unwrap()
                .syntax()
                .unwrap();
            assert!(core::ptr::eq(block.original().unwrap(), original));
            assert!(core::ptr::eq(block.block().root_source(), source));
            assert_eq!(
                block.text(block.block().span()),
                Some(block.block().source())
            );
        }
    }

    #[test]
    fn retained_sfc_public_cow_rows_cannot_mutate_the_original_neutral_facts() {
        let arena = Allocator::new();
        let source = "<script setup lang='ts'>interface Props { value: string }</script>";
        let owner = Rc::new(lower_sfc_native(
            &arena,
            source,
            DescriptorOptions {
                version: VueVersion::V3,
                dialect: VueDialect::Vue,
                template: SurfaceParseOptions::default(),
            },
        ));
        let retained = RetainedSfcTypeModule::observe(owner).unwrap();
        let mut public = retained.compatibility_rows();
        Arc::make_mut(&mut public).declarations.clear();
        assert!(public.declarations.is_empty());
        assert!(
            retained
                .compatibility_rows()
                .declarations
                .contains_key("Props")
        );
        assert_eq!(
            retained.blocks().next().unwrap().declarations()[0].name,
            "Props"
        );
    }
}
