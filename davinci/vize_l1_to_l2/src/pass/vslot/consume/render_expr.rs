//! Embedded render regions retain their own slot diagnostics and page ids.
use super::{Channels, ChildKind, ChildView, PageWalk, region};
use vize_l0::id::NodeId;
use vize_l2::{op::RenderExprOp, provenance::ProvenanceSink};

pub(super) fn visit(
    walk: &mut PageWalk,
    channels: &mut Channels<'_, impl ProvenanceSink>,
    id: Option<NodeId>,
    host: &RenderExprOp<'_>,
) -> ChildView {
    for part in &host.regions {
        let _ = region(walk, channels, &part.region.ops);
    }
    ChildView {
        id,
        span: host.span,
        kind: ChildKind::Content {
            implicit: true,
            default_slot: true,
        },
    }
}
