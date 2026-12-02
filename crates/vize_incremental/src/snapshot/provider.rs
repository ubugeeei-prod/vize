//! Explicit key protocols and homogeneous, typed retained region collections.

use super::region::{self, RegionLowering, RegionSyntax, SemanticRegionLowering};
use super::{BlockSnapshot, RegionSnapshot, Shared, Stages};
use crate::artifact::{
    BlockSource, PageArtifact, StageConfig, SurfaceArtifact, semantic_page_artifact,
    surface_artifact,
};
use vize_l0::key::ArtifactKey;
use vize_l1_to_l2::LegacyCaps;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Protocol {
    Transport,
    Semantic,
}

#[derive(Debug)]
pub(super) enum RegionCaptures {
    Transport(Vec<Shared<RegionSnapshot<RegionLowering>>>),
    Semantic(Vec<Shared<RegionSnapshot<SemanticRegionLowering>>>),
}

pub(super) trait RegionCapture: core::fmt::Debug + Sized + 'static {
    fn previous(regions: &RegionCaptures) -> &[Shared<RegionSnapshot<Self>>];
    fn pack(regions: Vec<Shared<RegionSnapshot<Self>>>) -> RegionCaptures;
    fn shifted(&self, from: u32, to: u32) -> Option<Self>;
    fn assemble<'r>(regions: impl Iterator<Item = &'r Self> + Clone) -> PageArtifact
    where
        Self: 'r;
}

impl RegionCapture for RegionLowering {
    fn previous(regions: &RegionCaptures) -> &[Shared<RegionSnapshot<Self>>] {
        match regions {
            RegionCaptures::Transport(regions) => regions,
            RegionCaptures::Semantic(_) => &[],
        }
    }
    fn pack(regions: Vec<Shared<RegionSnapshot<Self>>>) -> RegionCaptures {
        RegionCaptures::Transport(regions)
    }
    fn shifted(&self, from: u32, to: u32) -> Option<Self> {
        super::shift::shifted(self, from, to)
    }
    fn assemble<'r>(regions: impl Iterator<Item = &'r Self> + Clone) -> PageArtifact
    where
        Self: 'r,
    {
        let (folio, diagnostics) = region::assemble(regions);
        PageArtifact {
            key: ArtifactKey::of(&folio, 0),
            folio,
            diagnostics,
        }
    }
}

impl RegionCapture for SemanticRegionLowering {
    fn previous(regions: &RegionCaptures) -> &[Shared<RegionSnapshot<Self>>] {
        match regions {
            RegionCaptures::Semantic(regions) => regions,
            RegionCaptures::Transport(_) => &[],
        }
    }
    fn pack(regions: Vec<Shared<RegionSnapshot<Self>>>) -> RegionCaptures {
        RegionCaptures::Semantic(regions)
    }
    fn shifted(&self, from: u32, to: u32) -> Option<Self> {
        super::shift::shifted_semantic(self, from, to)
    }
    fn assemble<'r>(regions: impl Iterator<Item = &'r Self> + Clone) -> PageArtifact
    where
        Self: 'r,
    {
        let (page, diagnostics) = region::assemble_semantic(regions);
        PageArtifact::from_semantic(page, diagnostics)
    }
}

pub(super) trait StageProvider {
    type Lowering: RegionCapture;
    const PROTOCOL: Protocol;
    fn surface(&self, source: &BlockSource) -> Option<SurfaceArtifact>;
    fn page(&self, source: &BlockSource, config: StageConfig) -> Option<PageArtifact>;
    fn region(
        &self,
        source: &str,
        syntax: &RegionSyntax,
        caps: LegacyCaps,
    ) -> Option<Self::Lowering>;
    fn previous_regions<'s>(
        &self,
        old: Option<&'s Shared<BlockSnapshot>>,
    ) -> &'s [Shared<RegionSnapshot<Self::Lowering>>] {
        old.map_or(&[], |old| Self::Lowering::previous(&old.regions))
    }
}

impl StageProvider for Stages {
    type Lowering = RegionLowering;
    const PROTOCOL: Protocol = Protocol::Transport;
    fn surface(&self, source: &BlockSource) -> Option<SurfaceArtifact> {
        (self.surface)(source)
    }
    fn page(&self, source: &BlockSource, config: StageConfig) -> Option<PageArtifact> {
        (self.page)(source, config)
    }
    fn region(
        &self,
        source: &str,
        syntax: &RegionSyntax,
        caps: LegacyCaps,
    ) -> Option<Self::Lowering> {
        (self.region)(source, syntax, caps)
    }
}

pub(super) struct SemanticStages;

#[cfg(test)]
mod tests;

impl StageProvider for SemanticStages {
    type Lowering = SemanticRegionLowering;
    const PROTOCOL: Protocol = Protocol::Semantic;
    fn surface(&self, source: &BlockSource) -> Option<SurfaceArtifact> {
        surface_artifact(source)
    }
    fn page(&self, source: &BlockSource, config: StageConfig) -> Option<PageArtifact> {
        semantic_page_artifact(source, config)
    }
    fn region(
        &self,
        source: &str,
        syntax: &RegionSyntax,
        caps: LegacyCaps,
    ) -> Option<Self::Lowering> {
        region::lower_semantic_region(source, syntax, caps)
    }
}
