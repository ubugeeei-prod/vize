//! Product orchestration above the canonical L2 representation.
//!
//! Mandatory legalization remains in the conversion crate. Shared static
//! decisions are produced by L3 and held beside their frozen original owner.
//! Schema-1 pass names, grouping and observer attribution remain unchanged.

pub use vize_l1_to_l2::pass::L2_STAGE;
pub use vize_l1_to_l2::pass::{cfg, vfor, vif, vmodel, vslot};

mod dom;
mod driver;
pub mod legacy;
mod plan;
pub mod template;

pub use dom::run_dom_transform_with_profile;
pub use driver::{run_transform, run_transform_with_pass_hook, run_transform_with_profile};
pub use plan::TransformProfile;

/// The existing static pass vocabulary now attributed to its shared L3 producer.
pub mod hoist {
    pub use vize_l3::decision::{
        STATIC_OWNER_DESC as DESC, STATIC_OWNER_NAME as NAME, STATIC_PROPS, STATIC_SUBTREE,
    };

    use vize_l0::{
        pass::{NoRemarks, RemarkSink},
        side_table::SideTable,
    };
    use vize_l1_to_l2::Lowered;
    use vize_l2::provenance::ProvenanceSink;
    use vize_l3::decision::{StaticOwner, build_static_owner_decisions_observed};

    /// Owned facts for query/oracle consumers; this table cannot authorize emission.
    pub fn run(lowered: &mut Lowered<'_, impl ProvenanceSink>) -> SideTable<StaticOwner> {
        run_remarked(lowered, &mut NoRemarks)
    }

    #[expect(
        clippy::expect_used,
        reason = "the lowering's page-id accounting is a producer invariant"
    )]
    pub fn run_remarked(
        lowered: &mut Lowered<'_, impl ProvenanceSink>,
        remarks: &mut impl RemarkSink,
    ) -> SideTable<StaticOwner> {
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
        result.into_owners()
    }
}

use vize_l0::pass::{PassDesc, Pipeline};

/// The original ordered catalogue: mandatory legalization before optional analyses.
/// Text and control facts are already published by lowering.
pub const TRANSFORM_PASSES: &[PassDesc] = &[vslot::DESC, vmodel::DESC, hoist::DESC, cfg::DESC];
/// Keep schema-1 attribution and analysis grouping while orchestration lives above L2.
pub const TRANSFORM: Pipeline = Pipeline::new(L2_STAGE, TRANSFORM_PASSES);

const _: () = assert!(TRANSFORM.group_count() == 3);
const _: () = assert!(!TRANSFORM.is_fully_serialized());
const _: () = {
    let group = match TRANSFORM.group(2) {
        Some(group) => group,
        None => panic!("the third group exists"),
    };
    assert!(group.start == 2 && group.len == 2 && !group.is_barrier);
};

#[cfg(test)]
mod tests;
