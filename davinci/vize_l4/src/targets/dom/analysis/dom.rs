//! Direct emitter preparation without observer-visible preserving passes.

use super::{L2_STAGE, TransformProfile, driver::Owner, legacy, vmodel, vslot};
use crate::targets::dom::artifact::PreparedDom;
use vize_l0::pass::{NoRemarks, PassFailure, PassObserver, Pipeline, run_pipeline};
use vize_l1_to_l2::{
    Lowered,
    pass::{mandatory_obligations, report_failure},
};
use vize_l2::{analysis::pass_facts::L2Analyses, provenance::ProvenanceSink};

const DOM_LEGACY_TRANSFORM: Pipeline = Pipeline::new(L2_STAGE, &[legacy::DESC]);

pub fn run_dom_transform_with_profile<'owner, 'arena, P: ProvenanceSink, O: PassObserver>(
    lowered: &'owner mut Lowered<'arena, P>,
    observer: &mut O,
    profile: TransformProfile,
) -> PreparedDom<'owner, 'arena, P> {
    let mut facts = L2Analyses::default();
    let mut owner = Owner::new(lowered);
    if mandatory_obligations(owner.lowered()).normalization() {
        #[cfg(debug_assertions)]
        let mut verify = vize_l2::verify::VerifyObserver::new();
        let outcome = run_pipeline(&DOM_LEGACY_TRANSFORM, observer, |event| {
            if event.desc() != legacy::DESC {
                return Err(PassFailure::new("pipeline pass has no registered body"));
            }
            facts.filters = legacy::run(owner.mutable());
            #[cfg(debug_assertions)]
            owner.verify(&mut verify, event, &facts);
            Ok(())
        });
        if let Err(failure) = outcome {
            report_failure(owner.mutable(), failure);
        }
    }
    // The direct path consumes the families published by normalization.
    let obligations = mandatory_obligations(owner.lowered());
    if obligations.slot_classification() {
        facts.slot_facts = vslot::run(owner.mutable());
    }
    if obligations.model_diagnostics() {
        facts.model_faults = vmodel::run(owner.mutable());
    }
    owner.freeze(profile.includes_static_analysis(), &mut NoRemarks);
    owner.finish(facts)
}
