use super::{L2_STAGE, TRANSFORM, TRANSFORM_PASSES, cfg, hoist, vif, vmodel, vslot};
use vize_l0::pass::{Fusability, PassKind, Preserved};

#[test]
fn the_pipeline_holds_exactly_the_landed_passes() {
    assert_eq!(TRANSFORM.stage, L2_STAGE);
    assert_eq!(TRANSFORM_PASSES.len(), 4);
    assert_eq!(TRANSFORM_PASSES[0], vslot::DESC);
    assert_eq!(TRANSFORM_PASSES[1], vmodel::DESC);
    assert_eq!(TRANSFORM_PASSES[2], hoist::DESC);
    assert_eq!(TRANSFORM_PASSES[3], cfg::DESC);
}

#[test]
fn the_vif_mirror_keeps_the_recorded_name() {
    assert_eq!(vif::NAME, "v-if");
}

#[test]
fn the_vslot_classification_is_pinned() {
    // The review-point classification, pinned so a drive-by re-kind
    // is a loud diff: see `vslot::DESC`'s docs for the reasoning
    // (again a *preserving* mandatory pass — installment 2's
    // recorded taxonomy tension, in the milder diagnosing form).
    assert_eq!(vslot::DESC.name, "v-slot");
    assert_eq!(vslot::DESC.kind, PassKind::MandatoryLowering);
    assert_eq!(vslot::DESC.fusability, Fusability::Barrier);
}

#[test]
fn the_vmodel_classification_is_pinned() {
    // The review-point classification, pinned so a drive-by re-kind
    // is a loud diff: see `vmodel::DESC`'s docs for the reasoning —
    // the series' FIRST `MandatoryDiagnostic` (the pass preserves
    // everything and its whole product is diagnostics plus the
    // fault record; nothing canonicalizes).
    assert_eq!(vmodel::DESC.name, "v-model");
    assert_eq!(vmodel::DESC.kind, PassKind::MandatoryDiagnostic);
    assert_eq!(vmodel::DESC.fusability, Fusability::Barrier);
}

#[test]
fn the_hoist_classification_is_pinned() {
    // The review-point classification, pinned so a drive-by re-kind
    // is a loud diff: see `hoist::DESC`'s docs for the reasoning —
    // the series' FIRST `Optional` (skipping loses optimization
    // facts only; the shipped lane's own `hoist_static: false`
    // default is the proof) and FIRST `Fusable` (a synthesized-
    // attribute analysis, single-visit and local).
    assert_eq!(hoist::DESC.name, "hoist-static");
    assert_eq!(hoist::DESC.kind, PassKind::Optional);
    assert_eq!(hoist::DESC.fusability, Fusability::Fusable);
    assert_eq!(hoist::DESC.preserved, Preserved::ALL);
}

#[test]
fn the_complexity_classification_is_pinned() {
    // See `cfg::DESC`'s docs: a pure analysis over a shared borrow
    // that no emitter reads, one pre-order visit.
    assert_eq!(cfg::DESC.name, "template-complexity");
    assert_eq!(cfg::DESC.kind, PassKind::Optional);
    assert_eq!(cfg::DESC.fusability, Fusability::Fusable);
    assert_eq!(cfg::DESC.preserved, Preserved::ALL);
}

#[test]
fn the_fusion_plan_is_two_lone_barriers_plus_one_fused_analysis_group() {
    // The review point's fusion question, answered as data: the
    // two mandatory passes fuse with nothing (law 1), and the two
    // fusable analyses share the first NON-barrier group — the
    // plan's first real fusion (four passes, three walks). Text,
    // `v-for`, and `v-if` facts are no longer transform passes at
    // all.
    for index in 0..2 {
        let group = TRANSFORM.group(index).expect("group exists");
        assert!(group.is_barrier && group.len == 1);
    }
    let fusable = TRANSFORM.group(2).expect("the third group exists");
    assert!(!fusable.is_barrier);
    assert_eq!((fusable.start, fusable.len), (2, 2));
    assert!(fusable.preserved == Preserved::ALL);
    assert_eq!(TRANSFORM.group(3), None);
    assert_eq!(TRANSFORM.group_count(), 3);
    assert!(!TRANSFORM.is_fully_serialized());
}
