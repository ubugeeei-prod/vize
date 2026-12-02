//! A DOM product whose facts borrow the exact input frozen by preparation.

use core::fmt;

use vize_l0::{id::NodeId, side_table::SideTable};
use vize_l1_to_l2::lower::Lowered;
use vize_l2::analysis::pass_facts::L2Analyses;
use vize_l3::decision::{StaticLevel, StaticOwner, StaticOwnerAnalysis};

// Empty op buffers may share an address; their containing root objects must
// still have distinct storage while both borrowed owners are alive.
const _: () = assert!(core::mem::size_of::<vize_l2::op::Region<'static>>() > 0);

/// One prepared DOM input, with its mandatory facts and L3 static decisions.
///
/// The shared input borrow prevents further edits while these facts are used.
/// Only the upper preparation driver can construct this product; a detached
/// table cannot be combined with an unrelated input at the emitter boundary.
///
/// The analysis borrows the actual root until preparation consumes it. The
/// prepared product then keeps the containing input immutably borrowed. An old
/// analysis therefore cannot survive dropping or replacing its original owner,
/// even if a later input would occupy the same container address.
///
/// Releasing the analysis before replacing its owner is valid; this also checks
/// the imports and analysis type used by the rejected examples below:
///
/// ```
/// use vize_l1_to_l2::lower::Lowered;
/// use vize_l3::decision::{StaticOwnerAnalysis, build_static_owner_decisions};
/// fn replace_after_release<'arena>(
///     slot: &mut Option<Lowered<'arena>>,
///     replacement: Lowered<'arena>,
/// ) {
///     let analysis: StaticOwnerAnalysis<'_, 'arena> =
///         build_static_owner_decisions(&slot.as_ref().expect("owner").artifact.root)
///             .expect("bounded owner");
///     assert_eq!(analysis.node_count(), slot.as_ref().expect("owner").op_count);
///     drop(analysis);
///     drop(slot.take());
///     *slot = Some(replacement);
/// }
/// ```
///
/// Dropping the original owner while retaining its analysis is rejected:
///
/// ```compile_fail,E0505
/// use vize_l1_to_l2::lower::Lowered;
/// use vize_l3::decision::{StaticOwnerAnalysis, build_static_owner_decisions};
/// fn drop_owner<'arena>(owner: Lowered<'arena>) {
///     let analysis: StaticOwnerAnalysis<'_, 'arena> =
///         build_static_owner_decisions(&owner.artifact.root).expect("bounded owner");
///     drop(owner);
///     drop(analysis);
/// }
/// ```
///
/// Replacing the value in place cannot preserve its old analysis:
///
/// ```compile_fail,E0506
/// use vize_l1_to_l2::lower::Lowered;
/// use vize_l3::decision::{StaticOwnerAnalysis, build_static_owner_decisions};
/// fn replace_owner<'arena>(mut owner: Lowered<'arena>, replacement: Lowered<'arena>) {
///     let analysis: StaticOwnerAnalysis<'_, 'arena> =
///         build_static_owner_decisions(&owner.artifact.root).expect("bounded owner");
///     owner = replacement;
///     drop(analysis);
/// }
/// ```
///
/// Removing and reusing the same optional owner slot is rejected too:
///
/// ```compile_fail,E0502
/// use vize_l1_to_l2::lower::Lowered;
/// use vize_l3::decision::{StaticOwnerAnalysis, build_static_owner_decisions};
/// fn reuse_slot<'arena>(slot: &mut Option<Lowered<'arena>>, replacement: Lowered<'arena>) {
///     let analysis: StaticOwnerAnalysis<'_, 'arena> =
///         build_static_owner_decisions(&slot.as_ref().expect("owner").artifact.root)
///             .expect("bounded owner");
///     drop(slot.take());
///     *slot = Some(replacement);
///     drop(analysis);
/// }
/// ```
///
/// ```compile_fail
/// use vize_l4::targets::dom::artifact::PreparedDom;
/// fn edit<P>(prepared: &PreparedDom<'_, '_, P>) {
///     prepared.lowered().artifact.root.ops.clear();
/// }
/// ```
///
/// A caller also cannot combine a detached table with an input:
///
/// ```compile_fail
/// use vize_l1_to_l2::lower::Lowered;
/// use vize_l2::analysis::pass_facts::L2Analyses;
/// use vize_l0::side_table::SideTable;
/// use vize_l3::decision::StaticOwner;
/// use vize_l4::targets::dom::artifact::PreparedDom;
/// fn forge<'owner, 'arena, P>(
///     lower: &'owner Lowered<'arena, P>,
///     facts: L2Analyses,
///     statics: SideTable<StaticOwner>,
/// ) -> PreparedDom<'owner, 'arena, P> {
///     PreparedDom { lower, facts, statics }
/// }
/// ```
pub struct PreparedDom<'owner, 'arena, P> {
    lower: &'owner Lowered<'arena, P>,
    facts: L2Analyses,
    statics: SideTable<StaticOwner>,
}

impl<'owner, 'arena, P> PreparedDom<'owner, 'arena, P> {
    pub(crate) fn new(
        lower: &'owner Lowered<'arena, P>,
        facts: L2Analyses,
        statics: StaticOwnerAnalysis<'owner, 'arena>,
    ) -> Self {
        // Both roots are still immutably borrowed here, so their nonzero
        // objects cannot have been dropped, moved, or replaced before this
        // comparison. Keep lower borrowed after consuming the analysis rows.
        assert!(
            core::ptr::eq(statics.root(), &lower.artifact.root),
            "prepared DOM root identity mismatch"
        );
        assert_eq!(
            lower.op_count,
            statics.node_count(),
            "prepared DOM page accounting mismatch"
        );
        Self {
            lower,
            facts,
            statics: statics.into_owners(),
        }
    }

    #[must_use]
    pub fn lowered(&self) -> &'owner Lowered<'arena, P> {
        self.lower
    }

    #[must_use]
    pub fn facts(&self) -> &L2Analyses {
        &self.facts
    }

    #[must_use]
    pub fn static_owners(&self) -> &SideTable<StaticOwner> {
        &self.statics
    }

    /// Exercise mandatory-fact refusals in the retained differential battery.
    /// Static decisions are always recomputed from this exact input; callers
    /// cannot inject a detached static table through this test-only surface.
    ///
    /// # Panics
    ///
    /// Panics if the supplied input violates the page-id accounting invariant.
    #[cfg(feature = "legacy-differential")]
    #[expect(
        clippy::expect_used,
        reason = "the retained refusal battery supplies bounded external L2 roots"
    )]
    #[must_use]
    pub fn for_fault_injection(lower: &'owner Lowered<'arena, P>, facts: L2Analyses) -> Self {
        let statics = vize_l3::decision::build_static_owner_decisions(&lower.artifact.root)
            .expect("fault-injection input exceeds page-id capacity");
        Self::new(lower, facts, statics)
    }

    /// Retain owned analysis rows after the prepared emitter borrow ends.
    #[must_use]
    pub fn into_facts(self) -> (L2Analyses, SideTable<StaticOwner>) {
        (self.facts, self.statics)
    }
}

// Schema-1 stage capture retains its original display even though the
// authoritative static rows now live in L3. These views borrow the existing
// map in its original iteration order; they allocate and copy no table.
impl<P> fmt::Debug for PreparedDom<'_, '_, P> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("L2Analyses")
            .field("filters", &self.facts.filters)
            .field("slot_facts", &self.facts.slot_facts)
            .field("model_faults", &self.facts.model_faults)
            .field("static_facts", &StaticTableDebug(self.static_owners()))
            .field("complexity", &self.facts.complexity)
            .finish()
    }
}

struct StaticTableDebug<'a>(&'a SideTable<StaticOwner>);

impl fmt::Debug for StaticTableDebug<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SideTable")
            .field("entries", &StaticMapDebug(self.0))
            .finish()
    }
}

struct StaticMapDebug<'a>(&'a SideTable<StaticOwner>);

impl fmt::Debug for StaticMapDebug<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_map()
            .entries(
                self.0
                    .iter()
                    .map(|(id, fact): (NodeId, &StaticOwner)| (id, StaticRowDebug(fact))),
            )
            .finish()
    }
}

struct StaticRowDebug<'a>(&'a StaticOwner);

impl fmt::Debug for StaticRowDebug<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("StaticAnalysis")
            .field("level", &StaticLevelDebug(self.0.static_level))
            .field("props_hoistable", &self.0.hoist.props())
            .field("nested_static", &self.0.nested_static)
            .field("native_descendants", &self.0.native_descendants)
            .field("foreign", &self.0.foreign)
            .finish()
    }
}

struct StaticLevelDebug(StaticLevel);

impl fmt::Debug for StaticLevelDebug {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self.0 {
            StaticLevel::Dynamic => "NotStatic",
            StaticLevel::DynamicText => "HasDynamicText",
            StaticLevel::Static => "FullyStatic",
        })
    }
}

#[cfg(test)]
#[expect(
    clippy::expect_used,
    clippy::panic,
    reason = "ownership regression controls require genuine bounded owners and successful emission"
)]
mod tests {
    use super::PreparedDom;
    use crate::targets::dom::{analysis::run_transform, artifact::emit_dom};
    use vize_l0::{Allocator, pass::NoObserver};
    use vize_l1::markup::parse;
    use vize_l1_to_l2::lower::lower;
    use vize_l2::analysis::pass_facts::L2Analyses;
    use vize_l3::decision::{StaticLevel, build_static_owner_decisions};

    #[test]
    fn normal_preparation_keeps_original_static_rows_usable_by_emission() {
        let arena = Allocator::default();
        let (surface, errors) = parse(&arena, "<div title='kept'/>");
        assert!(errors.is_empty());
        let mut lower = lower(&arena, &surface, &errors);
        let prepared = run_transform(&mut lower, &mut NoObserver);
        assert_eq!(prepared.lowered().op_count, 1);
        let owners = prepared.static_owners().sorted_entries();
        let [(_, owner)] = owners.as_slice() else {
            panic!("one static element owner");
        };
        assert_eq!(owner.static_level, StaticLevel::Static);
        assert!(owner.hoist.subtree() && owner.hoist.props());
        let emitted = emit_dom(&prepared).expect("normal prepared DOM emits");
        let assembled = emitted.assembled();
        assert!(assembled.contains("div") && assembled.contains("kept"));
    }

    #[test]
    fn genuine_empty_owner_can_be_prepared_and_emitted() {
        let arena = Allocator::default();
        let (surface, errors) = parse(&arena, "");
        assert!(errors.is_empty());
        let lower = lower(&arena, &surface, &errors);
        assert!(lower.artifact.root.ops.is_empty());
        assert_eq!(lower.op_count, 0);
        let statics =
            build_static_owner_decisions(&lower.artifact.root).expect("empty analysis is bounded");
        let prepared = PreparedDom::new(&lower, L2Analyses::default(), statics);
        assert!(prepared.static_owners().is_empty());
        let emitted = emit_dom(&prepared).expect("matching empty owner emits");
        assert!(emitted.code.contains("return null"));
    }

    #[test]
    #[should_panic(expected = "prepared DOM root identity mismatch")]
    fn same_count_empty_analysis_from_foreign_owner_is_rejected() {
        let arena = Allocator::default();
        let (surface, errors) = parse(&arena, "");
        assert!(errors.is_empty());
        let original = lower(&arena, &surface, &errors);
        let foreign = lower(&arena, &surface, &errors);
        assert!(original.artifact.root.ops.is_empty());
        assert!(foreign.artifact.root.ops.is_empty());
        assert_eq!(original.op_count, 0);
        assert_eq!(original.op_count, foreign.op_count);
        assert!(!core::ptr::eq(
            &original.artifact.root,
            &foreign.artifact.root
        ));
        let statics = build_static_owner_decisions(&original.artifact.root)
            .expect("empty analysis is bounded");
        assert!(statics.owners().is_empty());
        assert_eq!(statics.node_count(), foreign.op_count);
        let _ = PreparedDom::new(&foreign, L2Analyses::default(), statics);
    }
}
