//! The native carrier retains exactly one owned transport plus opaque roles.

use super::{
    Allocator, Diagnostic, LegacyCaps, RegionSyntax, SourceRoot, Stage,
    lower_source_block_with_caps,
};
use vize_l2::dump::SemanticPage;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::snapshot) struct SemanticRegionLowering {
    pub page: SemanticPage,
    pub surface: Vec<Diagnostic>,
    pub semantic: Vec<Diagnostic>,
}

pub(in crate::snapshot) fn lower_semantic_region(
    block: &str,
    region: &RegionSyntax,
    caps: LegacyCaps,
) -> Option<SemanticRegionLowering> {
    let start = region.start as usize;
    let slice = block.get(start..start.checked_add(region.text.len())?)?;
    let allocator = Allocator::default();
    let (tree, errors) = vize_l1::markup::parse(&allocator, slice);
    let frame = SourceRoot::new(block)
        .and_then(|root| root.block(slice, region.start))
        .ok()?;
    let lowered = lower_source_block_with_caps(&allocator, &tree, &errors, frame, caps);
    let page = SemanticPage::of(&lowered.artifact.root.ops);
    let (surface, semantic) = lowered
        .diagnostics
        .into_iter()
        .partition(|diagnostic| diagnostic.stage == Stage::Surface);
    Some(SemanticRegionLowering {
        page,
        surface,
        semantic,
    })
}

pub(in crate::snapshot) fn assemble_semantic<'r>(
    regions: impl Iterator<Item = &'r SemanticRegionLowering> + Clone,
) -> (SemanticPage, Vec<Diagnostic>) {
    let page = SemanticPage::assemble(regions.clone().map(|region| &region.page));
    let diagnostics = regions
        .clone()
        .flat_map(|region| region.surface.iter().cloned())
        .chain(regions.flat_map(|region| region.semantic.iter().cloned()))
        .collect();
    (page, diagnostics)
}
