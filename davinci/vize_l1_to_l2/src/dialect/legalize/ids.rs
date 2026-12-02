//! Page-order id shift after `.sync` inserts a listener per expanded op.

use alloc::vec::Vec as StdVec;

use vize_l0::id::NodeId;
use vize_l0::side_table::SideTable;
use vize_l2::op::{BindingOp, Op};
use vize_l2::provenance::ProvenanceSink;

use crate::lower::Lowered;
use crate::pass::walk::{PageWalk, visit_ops};

/// Page-order ids of every `vue.sync` binding, collected **before**
/// expansion so the shift `new = old + count(sync_id < old)` is exact.
pub(super) fn collect_sync_ids(ops: &[Op<'_>]) -> StdVec<NodeId> {
    let mut walk = PageWalk::new();
    let mut ids = StdVec::new();
    collect_ops(&mut walk, ops, &mut ids);
    ids
}

fn collect_ops(walk: &mut PageWalk, ops: &[Op<'_>], ids: &mut StdVec<NodeId>) {
    for op in ops {
        let _ = walk.mint();
        match op {
            Op::Element(element) => {
                collect_bindings(walk, &element.bindings, ids);
                collect_ops(walk, &element.children.ops, ids);
            }
            Op::Component(component) => {
                walk.skip_callee(&component.callee);
                collect_bindings(walk, &component.bindings, ids);
                collect_ops(walk, &component.children.ops, ids);
            }
            Op::Slot(slot) => {
                collect_bindings(walk, &slot.bindings, ids);
                collect_ops(walk, &slot.fallback.ops, ids);
            }
            Op::If(if_op) => {
                for branch in &if_op.branches {
                    collect_ops(walk, &branch.region.ops, ids);
                }
            }
            Op::And(and) => collect_ops(walk, &and.region.ops, ids),
            Op::For(for_op) => for_op
                .regions()
                .for_each(|region| collect_ops(walk, &region.ops, ids)),
            Op::OriginalFor(for_op) => collect_ops(walk, &for_op.region.ops, ids),
            Op::RenderExpr(host)
            | Op::RenderSlotProbeOnce(host)
            | Op::DefaultSlotValue(host)
            | Op::SlotObjectProperties(host) => host
                .regions
                .iter()
                .for_each(|part| collect_ops(walk, &part.region.ops, ids)),
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_) => {}
        }
    }
}

fn collect_bindings(walk: &mut PageWalk, bindings: &[BindingOp<'_>], ids: &mut StdVec<NodeId>) {
    for binding in bindings {
        if let Some(id) = walk.mint()
            && matches!(binding, BindingOp::VueSync(_))
        {
            ids.push(id);
        }
    }
}

/// Rekey lowering side tables and provenance after `.sync` insertion.
pub(super) fn rekey(lowered: &mut Lowered<'_, impl ProvenanceSink>, sync_ids: &[NodeId]) {
    if sync_ids.is_empty() {
        return;
    }
    rekey_table(&mut lowered.artifact.scopes, sync_ids);
    rekey_table(&mut lowered.artifact.texts, sync_ids);
    rekey_table(&mut lowered.artifact.if_facts, sync_ids);
    rekey_table(&mut lowered.artifact.for_facts, sync_ids);
    rekey_table(&mut lowered.artifact.branch_fragments, sync_ids);
    rekey_table(&mut lowered.artifact.loop_fragments, sync_ids);
    if let Some(records) = lowered.artifact.provenance.kept() {
        for record in records {
            if let Some(id) = record.node {
                record.node = Some(shift(id, sync_ids));
            }
        }
    }
}

fn rekey_table<T: Clone>(table: &mut SideTable<T>, sync_ids: &[NodeId]) {
    let entries: StdVec<(NodeId, T)> = table
        .sorted_entries()
        .into_iter()
        .map(|(id, value)| (id, value.clone()))
        .collect();
    table.clear();
    for (id, value) in entries {
        table.insert(shift(id, sync_ids), value);
    }
}

fn shift(old: NodeId, sync_ids: &[NodeId]) -> NodeId {
    let extra = sync_ids
        .iter()
        .filter(|id| id.index() < old.index())
        .count();
    let extra = u32::try_from(extra).unwrap_or(u32::MAX);
    NodeId::from_index(old.index().saturating_add(extra)).unwrap_or(old)
}

/// Re-derive `op_count` from the rewritten tree (bindings inserted).
pub(super) fn recount<P>(lowered: &mut Lowered<'_, P>) {
    let mut walk = PageWalk::new();
    visit_ops(&mut walk, &mut lowered.artifact.root.ops, &mut |_, _| {});
    lowered.op_count = walk.minted();
}
