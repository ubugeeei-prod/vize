//! The L2 verifier: local invariant checks between passes, debug/CI only.
//!
//! The GHC `-dcore-lint` discipline, imported per
//! `docs/davinci/prior-art-toolchains.md`: every check is **local** — a
//! node plus the facts it and its neighbours already declare (spans, side
//! tables, the arena stamp) — with no global inference and no fixpoint;
//! whole-program checks are barrier analyses and belong to P3-1's phase
//! validator, not here. Verifiers run between passes, after each fused
//! group minimum, so a failure names the offending pass instead of the
//! end of the pipeline ("checks the compiler's sanity, not yours").
//!
//! # The invariant catalogue
//!
//! Documented in `docs/davinci/plan/folio-format.md` ("L2 verifier
//! invariants") — the format doc is where "canonical" is written down.
//!
//! | code   | rigor      | invariant                                        |
//! | ------ | ---------- | ------------------------------------------------ |
//! | L2V001 | structural | a span never runs backwards                      |
//! | L2V002 | structural | a nested span stays inside its owner's           |
//! | L2V003 | structural | every side-table `NodeId` resolves               |
//! | L2V004 | canonical  | `ui.if` owns at least one branch                 |
//! | L2V005 | canonical  | the leading branch carries a condition           |
//! | L2V006 | canonical  | an unconditional branch is the trailing branch   |
//! | L2V007 | structural | render-expression regions match maximal JSX roots |
//!
//! [`Rigor`] follows `PassKind`: the structural set holds after every
//! pass; the canonical set additionally holds from the first
//! `MandatoryLowering` pass on — the kind that canonicalizes
//! (`davinci/vize_davinci/src/pass/kind.rs`) — and diagnostic/optional
//! passes never change the rigor. Expr-ref liveness is the one check with
//! no code of its own: it reuses the P1-11 arena-generation stamp
//! ([`observer::VerifyObserver::check_live`]) rather than inventing a
//! second mechanism.
//!
//! # Historical transport and current structure
//!
//! [`verify`] keeps the strict historical [`L2Page`] checks and deterministic
//! aggregate reports. This raw transport deliberately omits current use roles;
//! parsing it cannot recover a zero-region retained-slot role.
//!
//! [`VerifyObserver::check_current`] instead borrows actual live Parts and
//! reuses the factory's structural checks without reparsing or sealing. It
//! reports the first typed node/host/scope/fact failure. Generic provenance is
//! opaque to that route, and no source/native/cooked-text authority is granted.
//! Table checks still use the unchanged projected page's dense op count.
//!
//! # Verification never ships (guardrail 5)
//!
//! These functions are pure and always compile, but the between-pass
//! integration ([`observer::VerifyObserver`]) is empty outside
//! `debug_assertions`: the release struct is a ZST with empty check
//! bodies, const-asserted in [`observer`]. A release pipeline makes zero
//! verifier calls.

use alloc::vec::Vec;
use core::fmt;

use vize_l0::side_table::SideTable;
use vize_l0::{Span, String, cstr};

use crate::dump::Page as L2Page;

mod current;
pub mod observer;
mod walk;

pub use observer::VerifyObserver;

/// Which invariant set applies, tracking the artifact's raw → canonical
/// state (`davinci/vize_davinci/src/pass/canonical.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rigor {
    /// No mandatory-lowering pass has run: structural invariants only.
    Raw,
    /// A mandatory-lowering pass has canonicalized: the canonical-form
    /// invariants hold as well, and every later pass must preserve them.
    Canonical,
}

/// Which invariant a [`Violation`] reports.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ViolationCode {
    /// L2V001 — a span runs backwards (`start > end`).
    SpanOrder,
    /// L2V002 — a nested line's span escapes its owner's.
    RegionNesting,
    /// L2V003 — a side table references a node the artifact does not
    /// number.
    IdResolution,
    /// L2V004 — `ui.if` owns no branch.
    EmptyIf,
    /// L2V005 — the leading branch of `ui.if` is unconditional.
    LeadingElse,
    /// L2V006 — an unconditional branch is not the trailing branch.
    BranchOrder,
    /// L2V007 — a host expression and its maximal lazy regions disagree.
    RenderRegions,
}

impl ViolationCode {
    /// The stable code every rendering starts with.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            ViolationCode::SpanOrder => "L2V001",
            ViolationCode::RegionNesting => "L2V002",
            ViolationCode::IdResolution => "L2V003",
            ViolationCode::EmptyIf => "L2V004",
            ViolationCode::LeadingElse => "L2V005",
            ViolationCode::BranchOrder => "L2V006",
            ViolationCode::RenderRegions => "L2V007",
        }
    }
}

/// One rejected invariant.
///
/// Not a `vize_l0::diag::Diagnostic` on purpose: the unified
/// channel carries what the **user** must see about their source, while a
/// verifier finding is a compiler-bug report about an artifact no user
/// wrote ("checks the compiler's sanity, not yours"). It renders as one
/// line — `{code} @{start}:{end} {message}`, canonical `en` locale — and
/// the TS-18 fixture set pins those renderings whole, no partial matching.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Violation {
    /// The invariant rejected.
    pub code: ViolationCode,
    /// The offending line's span; `@0:0` for a reference with no source
    /// anchor of its own (L2V003).
    pub span: Span,
    /// The full message. Owned, like every diagnostic that outlives its
    /// compile (the P1-11 contract).
    pub message: String,
}

impl fmt::Display for Violation {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{} @{}:{} {}",
            self.code.as_str(),
            self.span.start,
            self.span.end,
            self.message
        )
    }
}

/// The code is a single-byte tag on every target; the violation is
/// message (24) + span (8) + tag, padded to 40 — a 64-bit figure of a
/// pointer-containing struct, so it carries the `vize_relief` guard.
const _: () = assert!(size_of::<ViolationCode>() == 1);
#[cfg(target_pointer_width = "64")]
const _: () = assert!(size_of::<Violation>() == 40);

/// Check the tree-shaped invariants of `folio` at `rigor`, in one walk.
///
/// Returns every violation in page order (the order `print` emits lines);
/// an empty vector means the artifact holds the invariants. The side-table
/// check is [`verify_table`] — id resolution needs the table, which the
/// tree does not carry.
#[must_use]
pub fn verify(folio: &L2Page, rigor: Rigor) -> Vec<Violation> {
    let mut out = Vec::new();
    walk::walk(folio, rigor, &mut out);
    out
}

/// Check that every [`NodeId`](vize_l0::id::NodeId) `table`
/// references resolves in `folio`.
///
/// L2 ids are dense and page-ordered — every op line top to bottom, `attr`
/// and `branch` lines carry no id — so a reference resolves iff its index
/// is below the artifact's total op count, the same count the printed
/// `ops=` header states (`folio-format.md`, "Node numbering"). Dangling
/// references are reported in ascending id order, one violation each.
#[must_use]
pub fn verify_table<T>(folio: &L2Page, table: &SideTable<T>) -> Vec<Violation> {
    let count = folio.op_count();
    let mut out = Vec::new();
    for (id, _) in table.sorted_entries() {
        if u64::from(id.index()) >= count {
            out.push(Violation {
                code: ViolationCode::IdResolution,
                span: Span::new(0, 0),
                message: cstr!("side table references {id}, but the artifact numbers {count} ops"),
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{Rigor, Violation, ViolationCode, verify, verify_table};
    use crate::dump::Page as L2Page;
    use alloc::vec;
    use vize_l0::id::NodeId;
    use vize_l0::side_table::SideTable;
    use vize_l0::{Span, cstr};

    #[test]
    fn codes_render_as_their_stable_strings() {
        assert_eq!(ViolationCode::SpanOrder.as_str(), "L2V001");
        assert_eq!(ViolationCode::RegionNesting.as_str(), "L2V002");
        assert_eq!(ViolationCode::IdResolution.as_str(), "L2V003");
        assert_eq!(ViolationCode::EmptyIf.as_str(), "L2V004");
        assert_eq!(ViolationCode::LeadingElse.as_str(), "L2V005");
        assert_eq!(ViolationCode::BranchOrder.as_str(), "L2V006");
    }

    #[test]
    fn a_violation_renders_as_one_line() {
        let violation = Violation {
            code: ViolationCode::EmptyIf,
            span: Span::new(3, 9),
            message: cstr!("`ui.if` owns no branch"),
        };
        assert_eq!(
            cstr!("{violation}").as_str(),
            "L2V004 @3:9 `ui.if` owns no branch"
        );
    }

    #[test]
    fn an_empty_page_holds_every_invariant_at_both_rigors() {
        let folio = L2Page::default();
        assert_eq!(verify(&folio, Rigor::Raw), vec![]);
        assert_eq!(verify(&folio, Rigor::Canonical), vec![]);
    }

    #[test]
    fn an_empty_side_table_dangles_nothing() {
        let folio = L2Page::default();
        let table: SideTable<u8> = SideTable::new();
        assert_eq!(verify_table(&folio, &table), vec![]);
    }

    #[test]
    fn a_dangling_reference_names_the_id_and_the_count_exactly() {
        let folio = L2Page::default();
        let mut table = SideTable::new();
        table.insert(
            NodeId::from_index(4).expect("index 4 has an id"),
            "stale fact",
        );
        let violations = verify_table(&folio, &table);
        assert_eq!(
            violations,
            vec![Violation {
                code: ViolationCode::IdResolution,
                span: Span::new(0, 0),
                message: cstr!("side table references %4, but the artifact numbers 0 ops"),
            }]
        );
    }
}
