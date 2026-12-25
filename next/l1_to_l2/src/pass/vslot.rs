//! The `v-slot` pass: the P2-9 port of
//! `compiler/legacy/atelier_core/src/steps/v_slot.rs` (with its
//! `params.rs` and `validate.rs` halves), re-expressed over the
//! `ui.slot-content` binding surface the lowering now keeps.
//!
//! # What survived the port, and where the rest went
//!
//! The old step file splits three ways — thinner absorption than v-if
//! (¾) or v-for (whole), because most of the legacy slot machinery
//! never lived in the transform lane at all:
//!
//! - **Absorbed by lowering (P2-8 + this installment):** the outlet
//!   half of the file (`transform_slot_outlet`'s name + fallback — the
//!   `ui.slot` op, implicit name normalized to `default` at lowering)
//!   and the outlet's custom-directive/`v-model` diagnostics; the
//!   authored spelling of `v-slot` itself — name position, modifiers,
//!   params — now lowers to the attached [`SlotContentOp`] instead of
//!   the P2-8 `defer.v-slot`, and the slot-props scope facts (recorded
//!   since P2-8) key that binding op.
//! - **DOM realization (P2-11):** the entire `codegen/slots/` tree the
//!   step file feeds — `RenderSlot`/`CreateSlots` registration, dynamic
//!   slot objects, conditional carriers, the JSX `v-slots` spread —
//!   plus forwarded slot props on outlets (`defer.slot-props`, waiting
//!   for `ui.bind`).
//! - **The pass body (here):** what `collect_slots`, `get_slot_name` /
//!   `params.rs`, and `validate.rs` establish — the **canonical slot
//!   grouping** published as [`SlotAnalysis`] per `ui.component`, the
//!   default-name and implicit-default-slot **synthesis** (the series'
//!   first [`ScopeOrigin::Synthesized`](vize_ir_l2::scope::ScopeOrigin::Synthesized) producer), the slot-props
//!   scope **consumption** (the vfor pattern extended to slot
//!   boundaries), and the four user diagnostics, wording pinned
//!   byte-identical to relief's.
//!
//! # The Synthesized producer
//!
//! Every name this pass invents is a recorded fact, never a naming
//! convention: a bare `v-slot`'s canonical name (`default`, rule
//! [`RULE_DEFAULT_NAME`]) and the implicit default group's name (rule
//! [`RULE_IMPLICIT_DEFAULT`]) carry
//! [`ScopeOrigin::Synthesized`](vize_ir_l2::scope::ScopeOrigin::Synthesized)`{rule}`; an authored `v-slot:default`
//! spells the same text under `Authored` with its span. The two can
//! therefore never be confused downstream — pinned both directions by
//! the suite. The pass synthesizes no *binding* names: slot-prop names
//! are authored or pattern-pending (#4365), and the P2-8 hygiene law
//! (fresh [`ScopeTag`](vize_ir_l2::scope::ScopeTag) per introduction site, identity `(name, tag)`)
//! is what the consumption validates across every slot boundary.
//!
//! # Classification (the review point)
//!
//! **`MandatoryLowering`, barrier** — see [`DESC`].
//!
//! - *Why mandatory:* the grouping is what slot compilation reads and
//!   the four diagnostics are user-visible at every tier (the legacy
//!   validation ran unconditionally); skipping the pass loses both.
//! - *Why `MandatoryLowering` and not `MandatoryDiagnostic`:* the pass
//!   establishes the invariant later stages assume — every component's
//!   canonical grouping, synthesized names as recorded facts — which is
//!   the lowering kind's literal definition ("the kind that
//!   canonicalizes"). It also diagnoses, which the diagnostic kind
//!   alone would cover; the choice follows what P2-11 consumes.
//!   Installment 2's recorded taxonomy tension applies here too, in a
//!   milder form: like v-for the pass **preserves the tree** (grouping
//!   is a published fact, not a mutation — a binding op cannot leave
//!   the surface without shifting every page-order id after it), so
//!   this is again a preserving mandatory pass, kept loud by the const
//!   pins.
//! - *Why barrier:* law 1 forces it, and slot gathering is literally
//!   the kind taxonomy's own example of what fusion breaks
//!   (`vize_shared_lib::pass::Fusability` — "sibling `v-else` collection,
//!   slot gathering"): a component's groups read across its whole
//!   child list, and tag freshness is a fact across the artifact.
//! - `Preserved::ALL`: nothing in the tree moves.
//!
//! # Facts and accounting
//!
//! The pass drives its own shaped recursion over the shared
//! [`super::walk::PageWalk`] (flat visitation cannot give a component
//! its children's carrier ids — the mint arithmetic still has one
//! home), count-asserted against the minted accounting on every run.
//! [`SlotAnalysis`] is keyed by the `ui.component`'s id, sparse: only
//! components with at least one group. Provenance: `pass.v-slot.scope`
//! per consumed params scope, `pass.v-slot.group` per grouped component
//! (static groups print quoted, dynamic in brackets, synthesized with a
//! leading `+`), and the two synthesis rules above; errors under
//! `error.v-slot-*`.

use alloc::vec::Vec as StdVec;

use vize_ir_l2::provenance::ProvenanceSink;
use vize_shared_lib::pass::{Fusability, PassDesc, PassKind, Preserved};
use vize_shared_lib::side_table::SideTable;

mod consume;
mod group;
mod spell;

use super::walk::{PageWalk, assert_accounting};
use crate::lower::{CompiledSink, Lowered};
use vize_ir_l2::artifact::L2TemplateParts;

/// The pass name in pipeline strings and folio pages.
pub const NAME: &str = "v-slot";

/// The pass description — classification reasoning in the module docs.
pub const DESC: PassDesc = PassDesc::new(
    NAME,
    PassKind::MandatoryLowering,
    Fusability::Barrier,
    // The pass mutates nothing: grouping and synthesis are published
    // facts beside the tree.
    Preserved::ALL,
);

/// The four diagnostics, byte-identical to relief's `ErrorCode` texts
/// (pinned against relief in the `vize_atelier_core` differential
/// suite, which owns the relief edge — ricalco must not depend on the
/// legacy AST crate).
pub const MISPLACED_MESSAGE: &str = "v-slot can only be used on components or <template> tags.";
/// See [`MISPLACED_MESSAGE`].
pub const MIXED_MESSAGE: &str = "Mixed v-slot usage with named slots detected.";
/// See [`MISPLACED_MESSAGE`].
pub const DUPLICATE_MESSAGE: &str = "Duplicate slot names detected.";
/// See [`MISPLACED_MESSAGE`].
pub const EXTRANEOUS_MESSAGE: &str =
    "Extraneous children found when component already has an explicit default slot.";

/// The rule under which a bare `v-slot`'s canonical name is invented.
pub const RULE_DEFAULT_NAME: &str = "normalize.v-slot.default-name";
/// The rule under which the implicit default group is invented.
pub const RULE_IMPLICIT_DEFAULT: &str = "normalize.v-slot.implicit-default";

pub use vize_ir_l2::analysis::slot_facts::{
    SlotAnalysis, SlotBound, SlotCarrier, SlotGroup, SlotName, SlotParams,
};

/// Run the pass over `lowered`.
///
/// One shaped page-order recursion: every `ui.slot-content`'s scope is
/// consumed where it stands, every `ui.component` is grouped from its
/// own spellings and its children's carriers, and the four validations
/// fire where the legacy lane fired them. The tree is not touched;
/// diagnostics and provenance append to `lowered`'s own channels.
///
/// # Panics
///
/// Panics on a broken accounting or hygiene law — a compiler bug, never
/// an input property: the re-derived count disagreeing with the minted
/// accounting, a params-bearing spelling without a scope entry (or a
/// paramless one with), a reused tag, or recorded bindings that
/// disagree with the params surface.
#[must_use]
pub fn run(lowered: &mut Lowered<'_, impl CompiledSink>) -> SideTable<SlotAnalysis> {
    CompiledSink::slot_facts(lowered)
}

/// The body of [`run`] for one sink.
pub(crate) fn facts_of(lowered: &mut Lowered<'_, impl ProvenanceSink>) -> SideTable<SlotAnalysis> {
    let Lowered {
        artifact:
            L2TemplateParts {
                root,
                provenance,
                scopes,
                branch_fragments,
                loop_fragments,
                ..
            },
        op_count,
        diagnostics,
        ..
    } = lowered;
    let mut channels = consume::Channels {
        scopes,
        wrappers: branch_fragments,
        for_wrappers: loop_fragments,
        diagnostics,
        provenance,
        seen_tags: StdVec::new(),
        facts: SideTable::new(),
    };
    let mut walk = PageWalk::new();
    consume::region(&mut walk, &mut channels, &root.ops);
    assert_accounting(&walk, *op_count, NAME);
    channels.facts
}
