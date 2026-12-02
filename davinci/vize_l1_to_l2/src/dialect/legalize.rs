//! Vue 2 template-sugar legalization (P2-9 installment 7).
//!
//! The lowering admits `.sync` / `slot-scope` / pipe filters as dialect
//! payloads. This pass rewrites them into the Vue 3 surface the rest of
//! the pipeline already understands: `vue.sync` → `ui.bind` + `ui.on`,
//! `vue.slot-scope` → `ui.slot-content` (1:1, same introduction site),
//! `.native`/numeric keyCodes on `ui.on`, and `vue.filter` →
//! `_filter_*(...)`. The upper product plan selects this mandatory rewrite only when
//! the original lowering reports that sugar is present.

use vize_l0::pass::{Fusability, PassDesc, PassKind, Preserved};
use vize_l2::analysis::pass_facts::FilterAssets;

use crate::lower::Lowered;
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

/// Legalize Vue 2 sugar in place, then recount and rekey.
pub fn run(lowered: &mut Lowered<'_, impl ProvenanceSink>) -> FilterAssets {
    let mut facts = FilterAssets::default();
    let allocator = lowered.allocator;
    let patterns = crate::registry::legalization_patterns(lowered.caps);
    let sync_ids = ids::collect_sync_ids(&lowered.artifact.root.ops);
    tree::map_binding_lists(&mut lowered.artifact.root.ops, &mut |bindings| {
        sync::expand(allocator, bindings);
        slot::convert(allocator, bindings);
        if patterns.vue2_events() {
            on::rewrite(allocator, bindings);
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
