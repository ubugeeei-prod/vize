//! P2-12a pre-L2 traversal baseline: the Vapor lane.
//!
//! One fused compile per ladder fixture, diffing
//! `vize_atelier_core::walk_probe` around it: the template-node visits and
//! stage tree-walks today's still-live pipeline makes. This is the sweep that
//! produced `docs/next/plan/walk-baseline.md` and filled
//! `budgets.toml [traversal]`; the numbers below are that record, pinned
//! exactly. Any change means a stage started or stopped walking the tree -
//! re-derive the baseline deliberately (`--nocapture` prints every row and
//! its per-stage breakdown) and move the budget entry with a reviewed PR, per
//! the ratchet rule at the top of `budgets.toml`.
//!
//! The same run also pins Davinci's side of the tie: the walks measured here
//! must equal `vize_inspector::legacy_plan::VAPOR.group_count()`, so the
//! pass-manager plan that *describes* the shipped pipeline cannot drift from
//! it silently. The plans live in `vize_inspector::legacy_plan` and are read from the dev-dependencies:
//! a published crate cannot depend on an unpublished one.
//!
//! The probe is process-global and monotone, so this file holds a single
//! `#[test]` in its own binary - the `davinci_expr_reparse_floor.rs` shape.

#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    reason = "test fixtures and insta snapshots use std strings and format"
)]

use davinci_harness::fixtures::{LADDER, template_block};
use vize_atelier_core::walk_probe::{WALK_STAGES, WalkCounts};
use vize_carton::Allocator;
use vize_compiler_vapor::{VaporCompilerOptions, compile_vapor};
use vize_inspector::legacy_plan;

/// fixture name -> (stage tree-walks, template-node visits) per fused compile.
const BASELINE: [(&str, u64, u64); 6] = [
    ("small", 2, 23),
    ("medium", 2, 82),
    ("large", 2, 118),
    ("stress-deep", 2, 203),
    ("stress-wide", 2, 4),
    ("stress-interp", 2, 3002),
];

#[test]
fn vapor_walk_baseline_holds() {
    let mut measured: Vec<(&str, u64, u64)> = Vec::new();

    for fixture in &LADDER {
        let template =
            template_block(fixture.source).expect("every ladder fixture has a template block");
        let allocator = Allocator::new();
        let before = WalkCounts::snapshot();
        // This remains the legacy plan's baseline. The explicit retained-lane
        // selector keeps measuring that lane without changing fixture values;
        // davinci_vapor_artifact separately pins zero legacy walks on admission.
        let _compiled = compile_vapor(
            &allocator,
            template,
            VaporCompilerOptions {
                davinci_retained_lane: true,
                ..Default::default()
            },
        );
        let delta = WalkCounts::snapshot().since(before);

        let breakdown = WALK_STAGES
            .iter()
            .filter(|stage| {
                delta.visits[**stage as usize] != 0 || delta.walks[**stage as usize] != 0
            })
            .map(|stage| {
                format!(
                    " {}={}/{}",
                    stage.as_str(),
                    delta.walks[*stage as usize],
                    delta.visits[*stage as usize]
                )
            })
            .collect::<String>();
        println!(
            "davinci.walk vapor {} walks={} visits={}{}",
            fixture.name,
            delta.total_walks(),
            delta.total_visits(),
            breakdown
        );

        // The Davinci plan and the pipeline it describes must agree on the
        // walk count. A plan that drifts from the compiler fails here, which
        // is why the plan is declared as data rather than written as a
        // comment (`vize_inspector::legacy_plan`).
        assert_eq!(
            delta.total_walks() as usize,
            legacy_plan::VAPOR.group_count(),
            "vapor {}: the measured walks disagree with legacy_plan::VAPOR",
            fixture.name
        );

        measured.push((fixture.name, delta.total_walks(), delta.total_visits()));
    }

    let expected: Vec<(&str, u64, u64)> = LADDER
        .iter()
        .map(|fixture| {
            *BASELINE
                .iter()
                .find(|(name, _, _)| *name == fixture.name)
                .unwrap_or_else(|| panic!("ladder fixture {} has no pinned baseline", fixture.name))
        })
        .collect();

    assert_eq!(
        measured, expected,
        "vapor: the pre-L2 traversal baseline moved from the pinned P2-12a record"
    );
}
