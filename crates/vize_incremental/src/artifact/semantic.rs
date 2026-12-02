//! Explicit native semantic keys; the public raw-page routes retain recipe4.

use super::{
    Allocator, BlockArtifacts, BlockKind, BlockSource, LegacyCaps, PageArtifact, StageConfig,
    is_html_template, lower_style_block, lower_with_caps, split_blocks, surface_artifact,
};
use vize_l2::dump::SemanticPage;

/// Capture current callee roles from actual lowered IR before discarding them
/// into the unchanged public raw folio. This grants no source admission.
pub fn semantic_page_artifact(source: &BlockSource, config: StageConfig) -> Option<PageArtifact> {
    let allocator = Allocator::default();
    if source.kind == BlockKind::Style {
        let op = lower_style_block(&allocator, source.text.as_str(), 0);
        return Some(PageArtifact::from_semantic(
            SemanticPage::of(core::slice::from_ref(&op)),
            Vec::new(),
        ));
    }
    if !is_html_template(source) {
        return None;
    }
    let caps = LegacyCaps::for_version(config.vue_version);
    let (tree, errors) = vize_l1::markup::parse(&allocator, source.text.as_str());
    let lowered = lower_with_caps(&allocator, &tree, &errors, caps);
    Some(PageArtifact::from_semantic(
        SemanticPage::of(&lowered.artifact.root.ops),
        lowered.diagnostics,
    ))
}

/// Native clean comparison for the role-aware resident and snapshot routes.
pub fn compute_semantic_file_artifacts(text: &str, config: StageConfig) -> Vec<BlockArtifacts> {
    split_blocks(text)
        .into_iter()
        .map(|slot| BlockArtifacts {
            surface: surface_artifact(&slot.source),
            page: semantic_page_artifact(&slot.source, config),
            source_key: slot.source.key,
            kind: slot.kind,
            ordinal: slot.ordinal,
            start: slot.start,
        })
        .collect()
}
