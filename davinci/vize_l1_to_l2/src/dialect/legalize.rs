//! Vue 2 template-sugar legalization (P2-9 installment 7).
//!
//! The lowering admits `.sync` / `slot-scope` / pipe filters as dialect
//! payloads. This pass rewrites them into the Vue 3 surface the rest of
//! the pipeline already understands: `vue.sync` → `ui.bind` + `ui.on`,
//! `vue.slot-scope` → `ui.slot-content` (1:1, same introduction site),
//! `.native`/numeric keyCodes on `ui.on`, and `vue.filter` →
//! `_filter_*(...)`. Vue 3 never enters ([`pipeline_for`]): the 3-pass
//! table is unchanged, a single `needs_sugar()` read.

use vize_l0::pass::{Fusability, PassDesc, PassKind, Pipeline, Preserved};
use vize_l2::analysis::pass_facts::FilterAssets;

use super::LegacyCaps;
use crate::lower::Lowered;
use vize_l2::op::{ComponentCallee, FrameworkSelection, FrameworkSelectorKind};
use vize_l2::provenance::ProvenanceSink;

mod filter;
mod ids;
mod on;
mod slot;
mod sync;
mod tree;

/// The pass name in pipeline strings and folio pages.
pub const NAME: &str = "legacy-sugar";

/// **`MandatoryLowering`, barrier** — skipping it leaves Vue 2 sugar as
/// dialect ops the rest of the lane does not consume; inserting `ui.on`
/// for `.sync` is a structural rewrite, so it is the lowering kind.
pub const DESC: PassDesc = PassDesc::new(
    NAME,
    PassKind::MandatoryLowering,
    Fusability::Barrier,
    // Inserted listeners shift every later page-order id; nothing that
    // ran before this pass (nothing does — we are first) is preserved
    // as a numbered fact.
    Preserved::NONE,
);

/// Vue 2's pipeline: this pass, then the Vue 3 table.
pub const LEGACY_PASSES: &[PassDesc] = &[
    DESC,
    crate::pass::vslot::DESC,
    crate::pass::vmodel::DESC,
    crate::pass::hoist::DESC,
    crate::pass::cfg::DESC,
];

/// The planned pipeline over [`LEGACY_PASSES`].
pub const LEGACY: Pipeline = Pipeline::new(crate::pass::L2_STAGE, LEGACY_PASSES);

// Five passes, four walks: the two optional analyses share the last one.
const _: () = assert!(LEGACY.group_count() == 4);
const _: () = assert!(!LEGACY.is_fully_serialized());

/// Vue 3 is the 4-pass table; every legacy dialect prepends this pass.
#[must_use]
pub const fn pipeline_for(caps: LegacyCaps) -> Pipeline {
    crate::registry::legalization_pipeline(caps)
}

/// Legalize Vue 2 sugar in place, then recount and rekey.
pub fn run(lowered: &mut Lowered<'_, impl ProvenanceSink>) -> FilterAssets {
    let mut facts = FilterAssets::default();
    let allocator = lowered.allocator;
    let patterns = crate::registry::legalization_patterns(lowered.caps);
    let sync_ids = ids::collect_sync_ids(&lowered.artifact.root.ops);
    tree::map_binding_lists(&mut lowered.artifact.root.ops, &mut |bindings, callee| {
        let selection = callee.as_deref().and_then(|callee| match callee {
            ComponentCallee::FrameworkSelection(selection)
                if selection.kind() == FrameworkSelectorKind::Binding =>
            {
                Some(*selection)
            }
            _ => None,
        });
        if selection.is_some_and(|selection| selection.validate(&[], bindings).is_err()) {
            // Keep malformed ordinary compatibility data invalid for the
            // checked consumer, rather than retargeting it during insertion.
            return;
        }
        let mut index = selection.map(FrameworkSelection::index);
        sync::expand(allocator, bindings, index.as_mut());
        slot::convert(allocator, bindings);
        if patterns.vue2_events() {
            on::rewrite(allocator, bindings);
        }
        if let (Some(ComponentCallee::FrameworkSelection(callee)), Some(selected), Some(index)) =
            (callee, selection, index)
            && let Ok(remapped) = FrameworkSelection::binding(bindings, index)
        {
            *callee = remapped.with_transport_spelling(selected.transport_spelling());
        }
    });
    ids::rekey(lowered, &sync_ids);
    if patterns.filters() {
        filter::rewrite(
            allocator,
            lowered.artifact.source,
            &mut lowered.artifact.root.ops,
            &mut lowered.artifact.texts,
            &mut facts,
        );
    }
    ids::recount(lowered);
    facts
}

#[cfg(test)]
mod tests {
    use super::{DESC, LEGACY, LEGACY_PASSES, pipeline_for};
    use crate::lower::LegacyCaps;
    use crate::pass::{TRANSFORM, TRANSFORM_PASSES};
    use vize_l0::config::VueVersion;
    use vize_l0::pass::{Fusability, PassKind, Preserved};

    #[test]
    fn vue3_keeps_the_four_pass_table() {
        assert_eq!(pipeline_for(LegacyCaps::VUE3), TRANSFORM);
        assert_eq!(TRANSFORM_PASSES.len(), 4);
    }

    #[test]
    fn vue2_prepends_the_legalizing_pass() {
        let caps = LegacyCaps::for_version(VueVersion::V2);
        assert_eq!(pipeline_for(caps), LEGACY);
        assert_eq!(LEGACY_PASSES.len(), 5);
        assert_eq!(LEGACY_PASSES[0], DESC);
        assert_eq!(DESC.name, "legacy-sugar");
        assert_eq!(DESC.kind, PassKind::MandatoryLowering);
        assert_eq!(DESC.fusability, Fusability::Barrier);
        assert_eq!(DESC.preserved, Preserved::NONE);
        assert_eq!(LEGACY.group_count(), 4);
    }
}
