//! Public observer records are an independent part of the production contract.

use davinci_test_support::static_facts_reference as static_facts;
use vize_l0::pass::observer::RecordedRemark;
use vize_l0::{
    Span, String,
    pass::{PassEvent, PassObserver, Pipeline, Remark, run_pipeline_remarked},
    side_table::SideTable,
};
use vize_l2::{
    artifact::L2Template,
    provenance::{NoProvenance, ProvenanceRecord},
};
use vize_l3::decision::{StaticOwner, build_static_owner_decisions_observed};

// Capture emission order too: the canonical collector's sorting could conceal
// an ordering regression in an observer that reads the stream directly.
#[derive(Default)]
struct Emissions(Vec<RecordedRemark>);

impl PassObserver for Emissions {
    const REMARKS: bool = true;

    fn on_remark(&mut self, event: &PassEvent<'_>, remark: &Remark<'_>) {
        self.0.push(RecordedRemark::of(event, remark));
    }
}

pub(crate) fn compare(artifact: &L2Template<'_>, owners: &SideTable<StaticOwner>) {
    let prefix = ProvenanceRecord {
        rule: String::from("retained.original.lowering"),
        node: None,
        before: String::from("authored source"),
        after: String::from("original lowerer record"),
        span: Span::new(0, 0),
    };
    let mut old_provenance = vec![prefix.clone()];
    let mut new_provenance = vec![prefix.clone()];
    let mut old_remarks = Emissions::default();
    let mut new_remarks = Emissions::default();
    let plan = Pipeline::new("s2", &[static_facts::DESC]);
    run_pipeline_remarked(&plan, &mut old_remarks, |_, remarks| {
        let _ = static_facts::run_remarked(
            artifact.root(),
            artifact.node_count(),
            &mut old_provenance,
            remarks,
        );
        Ok(())
    })
    .expect("original observed analysis");
    run_pipeline_remarked(&plan, &mut new_remarks, |_, remarks| {
        let observed =
            build_static_owner_decisions_observed(artifact.root(), &mut new_provenance, remarks)
                .expect("complete observed static-only walk");
        assert_eq!(
            observed.owners(),
            owners,
            "explaining does not change facts"
        );
        assert!(core::ptr::eq(observed.root(), artifact.root()));
        assert_eq!(observed.node_count(), artifact.node_count());
        Ok(())
    })
    .expect("replacement observed analysis");
    assert_eq!(old_provenance.first(), Some(&prefix));
    assert_eq!(new_provenance, old_provenance, "whole ordered provenance");
    assert_eq!(new_remarks.0, old_remarks.0, "whole ordered remarks");
    let mut prior_query_provenance = vec![prefix.clone()];
    let mut prior_query_remarks = Emissions::default();
    run_pipeline_remarked(&plan, &mut prior_query_remarks, |_, remarks| {
        let prior = static_facts::composed::run(
            artifact.root(),
            artifact.node_count(),
            &mut prior_query_provenance,
            remarks,
        );
        assert_eq!(
            prior.static_facts.sorted_entries(),
            static_facts::run(artifact.root(), artifact.node_count(), &mut NoProvenance)
                .sorted_entries()
        );
        assert_eq!(
            prior.complexity,
            vize_l2::analysis::template_complexity::run(artifact.root(), artifact.node_count())
        );
        Ok(())
    })
    .expect("prior independent compact-query analysis");
    assert_eq!(
        prior_query_provenance, old_provenance,
        "prior compact-query ordered provenance"
    );
    assert_eq!(
        prior_query_remarks.0, old_remarks.0,
        "prior compact-query ordered remarks"
    );
    let mut query_provenance = vec![prefix];
    let mut query_remarks = Emissions::default();
    run_pipeline_remarked(&plan, &mut query_remarks, |_, remarks| {
        let joint = vize_l3::decision::template_queries::run(
            artifact.root(),
            artifact.node_count(),
            &mut query_provenance,
            remarks,
        );
        assert_eq!(
            joint.static_owners.sorted_entries(),
            owners.sorted_entries()
        );
        assert_eq!(
            joint.complexity,
            vize_l2::analysis::template_complexity::run(artifact.root(), artifact.node_count())
        );
        Ok(())
    })
    .expect("composed query analysis");
    assert_eq!(
        query_provenance, old_provenance,
        "whole ordered compact-query provenance"
    );
    assert_eq!(
        query_remarks.0, old_remarks.0,
        "whole ordered compact-query remarks"
    );
    for record in query_provenance.iter().skip(1) {
        assert!(
            record.after.as_static_str().is_some(),
            "resident provenance retains constant storage"
        );
    }
}

#[test]
fn original_hoist_remark_fixtures_preserve_every_observer_record() {
    for source in [
        include_str!("../../../vize_l1_to_l2/tests/fixtures/hoist/blockers.vue"),
        include_str!("../../../vize_l1_to_l2/tests/fixtures/hoist/levels.vue"),
        include_str!("../../../vize_l1_to_l2/tests/fixtures/hoist/positions.vue"),
    ] {
        super::compare(source, vize_l1_to_l2::LegacyCaps::VUE3);
    }
}
