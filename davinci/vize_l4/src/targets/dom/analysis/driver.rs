//! Execute the original observed plan, then lend its frozen owner to emission.

use super::{TransformProfile, cfg, hoist, legacy, plan, vmodel, vslot};
use crate::targets::dom::artifact::PreparedDom;
use vize_l0::pass::{
    NoRemarks, PassEvent, PassFailure, PassObserver, RemarkSink, run_pipeline_remarked,
};
use vize_l1_to_l2::{
    Lowered,
    pass::{mandatory_obligations, report_failure},
};
use vize_l2::{analysis::pass_facts::L2Analyses, provenance::ProvenanceSink};
use vize_l3::decision::{StaticOwnerAnalysis, build_static_owner_decisions_observed};

pub(super) struct Owner<'owner, 'arena, P> {
    mutable: Option<&'owner mut Lowered<'arena, P>>,
    frozen: Option<&'owner Lowered<'arena, P>>,
    statics: Option<StaticOwnerAnalysis<'owner, 'arena>>,
}

impl<'owner, 'arena, P: ProvenanceSink> Owner<'owner, 'arena, P> {
    pub(super) fn new(lowered: &'owner mut Lowered<'arena, P>) -> Self {
        Self {
            mutable: Some(lowered),
            frozen: None,
            statics: None,
        }
    }

    #[expect(
        clippy::expect_used,
        reason = "the closed plan places every mutation before the static pass"
    )]
    pub(super) fn mutable(&mut self) -> &mut Lowered<'arena, P> {
        self.mutable
            .as_deref_mut()
            .expect("mandatory pass precedes owner freezing")
    }

    #[expect(
        clippy::expect_used,
        reason = "the driver always retains either its mutable or frozen original owner"
    )]
    pub(super) fn lowered(&self) -> &Lowered<'arena, P> {
        self.frozen
            .or(self.mutable.as_deref())
            .expect("original owner remains live")
    }

    #[expect(
        clippy::expect_used,
        reason = "validated lowering page accounting and the closed pass order are producer invariants"
    )]
    pub(super) fn freeze(&mut self, analyze: bool, remarks: &mut impl RemarkSink) {
        let lowered = self
            .mutable
            .take()
            .expect("owner freezes once after mandatory passes");
        let statics = if analyze {
            let result = build_static_owner_decisions_observed(
                &lowered.artifact.root,
                &mut lowered.artifact.provenance,
                remarks,
            )
            .expect("canonical lowering fits the original page-id boundary");
            assert_eq!(
                result.node_count(),
                lowered.op_count,
                "static analysis page accounting"
            );
            result
        } else {
            StaticOwnerAnalysis::empty(&lowered.artifact.root, lowered.op_count)
        };
        self.frozen = Some(lowered);
        self.statics = Some(statics);
    }

    #[expect(
        clippy::expect_used,
        reason = "freezing establishes both members of the private prepared product"
    )]
    pub(super) fn finish(mut self, facts: L2Analyses) -> PreparedDom<'owner, 'arena, P> {
        if self.mutable.is_some() {
            self.freeze(false, &mut NoRemarks);
        }
        PreparedDom::new(
            self.frozen.expect("owner is frozen before emission"),
            facts,
            self.statics
                .expect("every frozen owner has a matching static query"),
        )
    }

    #[expect(
        clippy::expect_used,
        reason = "the private catalogue cannot introduce a mutating or unknown pass after freezing"
    )]
    fn report_failure(&mut self, failure: PassFailure) {
        report_failure(
            self.mutable
                .as_deref_mut()
                .expect("invalid pass after owner freezing is a compiler invariant failure"),
            failure,
        );
    }

    #[cfg(debug_assertions)]
    pub(super) fn verify(
        &self,
        verify: &mut vize_l2::verify::VerifyObserver,
        event: &PassEvent<'_>,
        facts: &L2Analyses,
    ) {
        let lowered = self.lowered();
        verify.note(event);
        let folio = vize_l2::dump::Page::of(&lowered.artifact.root.ops);
        verify.check(event, &folio);
        verify.check_table(event, &folio, &lowered.artifact.scopes);
        verify.check_table(event, &folio, &lowered.artifact.texts);
        verify.check_table(event, &folio, &lowered.artifact.if_facts);
        verify.check_table(event, &folio, &lowered.artifact.for_facts);
        verify.check_table(event, &folio, &lowered.artifact.branch_fragments);
        verify.check_table(event, &folio, &lowered.artifact.loop_fragments);
        verify.check_table(event, &folio, &facts.slot_facts);
        verify.check_table(event, &folio, &facts.model_faults);
        if let Some(statics) = &self.statics {
            verify.check_table(event, &folio, statics.owners());
        }
    }
}

/// Run the complete observed transform plan above L2.
pub fn run_transform<'owner, 'arena, P: ProvenanceSink, O: PassObserver>(
    lowered: &'owner mut Lowered<'arena, P>,
    observer: &mut O,
) -> PreparedDom<'owner, 'arena, P> {
    run_transform_with_profile(lowered, observer, TransformProfile::DEFAULT)
}

pub fn run_transform_with_profile<'owner, 'arena, P: ProvenanceSink, O: PassObserver>(
    lowered: &'owner mut Lowered<'arena, P>,
    observer: &mut O,
    profile: TransformProfile,
) -> PreparedDom<'owner, 'arena, P> {
    run_transform_with_pass_hook(lowered, observer, profile, |_, _| {})
}

/// Preserve per-pass hooks and provenance while returning the exact frozen owner.
pub fn run_transform_with_pass_hook<'owner, 'arena, P, O, H>(
    lowered: &'owner mut Lowered<'arena, P>,
    observer: &mut O,
    profile: TransformProfile,
    mut after_pass: H,
) -> PreparedDom<'owner, 'arena, P>
where
    P: ProvenanceSink,
    O: PassObserver,
    H: FnMut(&PassEvent<'_>, &Lowered<'arena, P>),
{
    // The observed plan uses the original pre-normalization obligations.
    let pipeline = plan::pipeline_for_profile(mandatory_obligations(lowered), profile);
    let mut facts = L2Analyses::default();
    let mut owner = Owner::new(lowered);
    #[cfg(debug_assertions)]
    let mut verify = vize_l2::verify::VerifyObserver::new();
    let outcome = run_pipeline_remarked(&pipeline, observer, |event, remarks| {
        let name = event.desc().name;
        if name == legacy::DESC.name {
            facts.filters = legacy::run(owner.mutable());
        } else if name == vslot::DESC.name {
            facts.slot_facts = vslot::run(owner.mutable());
        } else if name == vmodel::DESC.name {
            facts.model_faults = vmodel::run(owner.mutable());
        } else if name == hoist::DESC.name {
            owner.freeze(true, remarks);
        } else if name == cfg::DESC.name {
            let lowered = owner.lowered();
            facts.complexity = Some(vize_l2::analysis::template_complexity::run(
                &lowered.artifact.root,
                lowered.op_count,
            ));
        } else {
            return Err(PassFailure::new("pipeline pass has no registered body"));
        }
        #[cfg(debug_assertions)]
        owner.verify(&mut verify, event, &facts);
        after_pass(event, owner.lowered());
        Ok(())
    });
    if let Err(failure) = outcome {
        owner.report_failure(failure);
    }
    owner.finish(facts)
}
