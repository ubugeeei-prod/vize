//! The L1 surface page as a keyed artifact (P5-1a).
//!
//! L1 cannot name `vize_davinci` (the stage-dependency table keeps it on
//! L0 alone), so its [`KeyedArtifact`] view lives in this conversion crate,
//! the one place that already joins L1 and the shared infrastructure. The
//! L2 page keys itself (`impl KeyedArtifact for L2Page` in `vize_ir_l2`).
//!
//! L1's page is its lossless render: every token slice in canonical order,
//! `Missing` holes included as empty pieces. Each piece is fed
//! length-prefixed, so the key covers the token segmentation (the tree's
//! terminal structure), not just the concatenated bytes. Token slices carry
//! no offsets, so the page is block-relative by construction and the block
//! start never enters the hash.

use vize_ir_l1::markup::SurfaceTree;
use vize_shared_lib::key::{KeySink, KeyedArtifact, schema};
use vize_shared_lib::stage::Stage;

/// An L1 surface tree viewed as its keyed page.
///
/// `ArtifactKey::of(&SurfacePage(&tree), block.start())` is the L1 key of
/// the block `tree` was parsed from.
#[derive(Debug, Clone, Copy)]
pub struct SurfacePage<'t, 'a>(pub &'t SurfaceTree<'a>);

impl KeyedArtifact for SurfacePage<'_, '_> {
    const STAGE: Stage = Stage::Surface;
    const SCHEMA_VERSION: u32 = schema::L1_SURFACE;

    fn feed_key(&self, sink: &mut KeySink) {
        vize_ir_l1::markup::render(self.0, &mut |piece| sink.feed_str(piece));
    }
}
