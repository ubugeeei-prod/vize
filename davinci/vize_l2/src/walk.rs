//! The page-order re-derivation walk the L2 passes share.
//!
//! L2 ids are positional (dense page order: op line, attached bindings,
//! then children — `folio-format.md`, "Node numbering"), so a pass that
//! keys facts re-derives them by walking in print order. The numbering
//! law has exactly one home here: a second walk with its own skip
//! arithmetic is the drift the P1-8 scanner split taught, and the
//! per-pass count assertion ([`assert_accounting`]) is what catches a
//! divergence between this walk and the lowering's minted accounting on
//! every run.
//!
//! [`visit_ops`] is the flat pre-order visitation the local passes
//! (`vif`, `vfor`) share. The `vslot` pass needs owner context — a
//! component's grouping reads its children's carriers and every
//! binding's own id — so it drives its own shaped recursion instead,
//! over the same [`PageWalk`]: the mint/skip arithmetic still lives only
//! here, and both shapes end at the same accounting assertion.

use crate::op::Op;
use vize_l0::ensure_sufficient_stack;
use vize_l0::id::NodeId;

mod nodes;
pub use nodes::{NodeEvent, NodeLimit, NodeRef, visit_events, visit_nodes};

/// The page-order id state of one pass run: a mirror of `Cx::mint_op`'s
/// numbering, saturation included.
#[derive(Debug, Clone, Default)]
pub struct PageWalk {
    next: u32,
    visits: u32,
    exhausted: bool,
}

impl PageWalk {
    #[must_use]
    #[inline]
    pub fn new() -> Self {
        Self {
            next: 0,
            visits: 0,
            exhausted: false,
        }
    }

    /// The current op's page-order id; `None` once the id space is
    /// exhausted (mirroring `Cx::mint_op`'s saturation).
    #[inline]
    pub fn mint(&mut self) -> Option<NodeId> {
        self.visits = self.visits.saturating_add(1);
        self.mint_attached()
    }

    /// Mint an attached binding's id without dispatching a region-op visit.
    #[inline]
    pub fn mint_attached(&mut self) -> Option<NodeId> {
        if self.exhausted {
            return None;
        }
        match NodeId::from_index(self.next) {
            Some(id) => {
                self.next += 1;
                Some(id)
            }
            None => {
                self.exhausted = true;
                None
            }
        }
    }

    /// How many ids this walk has minted (the page's `ops=` count).
    #[must_use]
    #[inline]
    pub fn minted(&self) -> u32 {
        self.next
    }

    /// How many real op visits this walk dispatched. Attached binding
    /// skips preserve id arithmetic but are not node visits.
    #[must_use]
    #[inline]
    pub fn visits(&self) -> u32 {
        self.visits
    }

    /// Skip `count` ids (an owner's attached bindings, numbered between
    /// its line and its children).
    #[inline]
    pub fn skip(&mut self, count: usize) {
        if self.exhausted {
            return;
        }
        match u32::try_from(count)
            .ok()
            .and_then(|count| self.next.checked_add(count))
        {
            Some(next) => self.next = next,
            None => self.exhausted = true,
        }
    }

    /// Direct callee attachments replace one former synthetic binding slot.
    pub fn skip_callee(&mut self, callee: &crate::op::ComponentCallee<'_>) {
        self.skip(callee.attached_count());
    }

    /// Whether any numbered node could not receive an id.
    #[must_use]
    #[inline]
    pub fn is_exhausted(&self) -> bool {
        self.exhausted
    }
}

/// Visit `ops` in page order, calling `visit` with each op's re-derived
/// id **before** descending into its regions (passes mutate an op's
/// surface, never its children's order, so pre-order is the one order
/// every pass needs).
pub fn visit_ops<'a>(
    walk: &mut PageWalk,
    ops: &mut [Op<'a>],
    visit: &mut impl FnMut(Option<NodeId>, &mut Op<'a>),
) {
    ensure_sufficient_stack(|| visit_ops_guarded(walk, ops, visit));
}

fn visit_ops_guarded<'a>(
    walk: &mut PageWalk,
    ops: &mut [Op<'a>],
    visit: &mut impl FnMut(Option<NodeId>, &mut Op<'a>),
) {
    for op in ops.iter_mut() {
        let id = walk.mint();
        visit(id, op);
        match op {
            Op::Element(element) => {
                walk.skip(element.bindings.len());
                visit_ops(walk, &mut element.children.ops, visit);
            }
            Op::Component(component) => {
                walk.skip_callee(&component.callee);
                walk.skip(component.bindings.len());
                visit_ops(walk, &mut component.children.ops, visit);
            }
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_) => {}
            Op::If(if_op) => {
                for branch in if_op.branches.iter_mut() {
                    visit_ops(walk, &mut branch.region.ops, visit);
                }
            }
            Op::And(and) => visit_ops(walk, &mut and.region.ops, visit),
            Op::RenderExpr(host)
            | Op::RenderSlotProbeOnce(host)
            | Op::DefaultSlotValue(host)
            | Op::SlotObjectProperties(host) => {
                for region in &mut host.regions {
                    visit_ops(walk, &mut region.region.ops, visit);
                }
            }
            Op::For(for_op) => {
                visit_ops(walk, &mut for_op.region.ops, visit);
                if let Some(empty) = for_op.host.as_mut().and_then(|host| host.empty.as_mut()) {
                    visit_ops(walk, &mut empty.ops, visit);
                }
            }
            Op::OriginalFor(for_op) => visit_ops(walk, &mut for_op.region.ops, visit),
            Op::Slot(slot) => {
                walk.skip(slot.bindings.len());
                visit_ops(walk, &mut slot.fallback.ops, visit);
            }
        }
    }
}

/// Assert the re-derived count against the lowering's minted accounting.
///
/// # Panics
///
/// Panics when the walk and the lowering disagree — a compiler bug by
/// the id law, never an input property.
#[inline]
pub fn assert_accounting(walk: &PageWalk, op_count: u32, pass: &str) {
    assert!(
        walk.exhausted || walk.next == op_count,
        "{pass} pass renumbering diverged from the minted accounting: \
         walked {} ops, the lowering minted {op_count}",
        walk.next,
    );
}

#[cfg(feature = "sparse-region-walk")]
pub(crate) use nodes::preorder::visit_sealed_nodes;
