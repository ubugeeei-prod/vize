//! A DOM product whose facts borrow the exact input frozen by preparation.

use core::fmt;

use vize_l0::{id::NodeId, side_table::SideTable};
use vize_l1_to_l2::lower::Lowered;
use vize_l2::analysis::pass_facts::L2Analyses;
use vize_l3::decision::{StaticLevel, StaticOwner, StaticOwnerAnalysis};

/// One prepared DOM input, with its mandatory facts and L3 static decisions.
///
/// The shared input borrow prevents further edits while these facts are used.
/// Only the upper preparation driver can construct this product; a detached
/// table cannot be combined with an unrelated input at the emitter boundary.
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
