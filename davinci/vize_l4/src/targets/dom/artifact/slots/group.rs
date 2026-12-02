use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;

use vize_l2::op::{IfOp, Op, Region};

use super::{SlotPiece, capture_child, emit_template_pieces, is_slot_template};
use crate::targets::dom::artifact::create_slots_walk::{advance_after_op, first_slot_template};
use crate::targets::dom::artifact::{EmitCx, EmitError, UnsupportedReason as Reason};
use vize_l2::analysis::slot_facts::{SlotAnalysis, SlotCarrier, SlotParams};
use vize_l2::walk::PageWalk;

pub(super) fn collect_pieces<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    children: &Region<'_>,
    facts: &SlotAnalysis,
    buckets: &mut [StdVec<SlotPiece<L>>],
) -> Result<(), EmitError> {
    let mut group_keys = group_branch_key_starts(cx, children, facts);
    if children
        .ops
        .iter()
        .all(|op| matches!(op, Op::Text(_) | Op::Interpolation(_)))
        && let Some((idx, group)) = facts
            .groups
            .iter()
            .enumerate()
            .find(|(_, group)| matches!(group.carrier, SlotCarrier::Component))
        && let Some(bucket) = buckets.get_mut(idx)
    {
        let params = scoped_params(&group.params);
        with_group_if_key(cx, &mut group_keys, idx, |cx| {
            crate::targets::dom::artifact::outlet::with_slot_params(cx, params, |cx| {
                emit_template_pieces(cx, children, bucket)
            })
        })?;
        if let Some(after) = group_keys.last().copied() {
            cx.if_branch_key = after;
        }
        return Ok(());
    }
    for op in children.ops.iter() {
        if crate::targets::dom::artifact::annotations::skip(cx, op) {
            continue;
        }
        match op {
            Op::Comment(_)
                if facts
                    .groups
                    .iter()
                    .any(|group| matches!(group.carrier, SlotCarrier::Template(_))) =>
            {
                let _id = cx.walk.mint();
            }
            Op::Element(element) if is_slot_template(element) => {
                let id = cx.walk.mint();
                cx.walk.skip(element.bindings.len());
                let found = facts.groups.iter().enumerate().find(
                    |(_, group)| matches!(group.carrier, SlotCarrier::Template(tid) if tid == id),
                );
                let Some((idx, group, bucket)) =
                    found.and_then(|(idx, group)| Some((idx, group, buckets.get_mut(idx)?)))
                else {
                    return Err(EmitError::unsupported_at(
                        Reason::SlotFactsMissingGroup,
                        element.span,
                    ));
                };
                let params = scoped_params(&group.params);
                with_group_if_key(cx, &mut group_keys, idx, |cx| {
                    crate::targets::dom::artifact::outlet::with_slot_params(cx, params, |cx| {
                        emit_template_pieces(cx, &element.children, bucket)
                    })
                })?;
            }
            Op::OriginalFor(for_op) => {
                return Err(EmitError::original_for_provider_unavailable(for_op));
            }
            _ => {
                let found = facts.groups.iter().enumerate().find(|(_, group)| {
                    matches!(
                        group.carrier,
                        SlotCarrier::Implicit | SlotCarrier::Component
                    )
                });
                let Some((idx, group, bucket)) =
                    found.and_then(|(idx, group)| Some((idx, group, buckets.get_mut(idx)?)))
                else {
                    return Err(EmitError::unsupported_op(Reason::SlotFactsMissingGroup, op));
                };
                let params = scoped_params(&group.params);
                let piece = with_group_if_key(cx, &mut group_keys, idx, |cx| {
                    crate::targets::dom::artifact::outlet::with_slot_params(cx, params, |cx| {
                        capture_child(cx, op)
                    })
                })?;
                bucket.push(piece);
            }
        }
    }
    if let Some(after) = group_keys.last().copied() {
        cx.if_branch_key = after;
    }
    Ok(())
}

fn scoped_params(params: &SlotParams) -> Option<&str> {
    match params {
        SlotParams::Scoped { text, .. } => Some(text.as_str()),
        SlotParams::Absent => None,
    }
}

fn group_branch_key_starts<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    children: &Region<'_>,
    facts: &SlotAnalysis,
) -> StdVec<u32> {
    let mut counts = facts.groups.iter().map(|_| 0u32).collect::<StdVec<_>>();
    let mut walk = cx.walk.clone();
    for op in children.ops.iter() {
        match op {
            Op::Element(element) if is_slot_template(element) => {
                let id = walk.mint();
                if let Some(count) = facts
                    .groups
                    .iter()
                    .position(
                        |group| matches!(group.carrier, SlotCarrier::Template(tid) if tid == id),
                    )
                    .and_then(|idx| counts.get_mut(idx))
                {
                    let mut nested = walk.clone();
                    let _id = nested.mint();
                    nested.skip(element.bindings.len());
                    *count = count.saturating_add(region_branch_key_count(
                        cx,
                        &element.children,
                        &mut nested,
                    ));
                }
                crate::targets::dom::artifact::create_slots_walk::advance_after_op(&mut walk, op);
            }
            _ => {
                if let Some(count) = facts
                    .groups
                    .iter()
                    .position(|group| {
                        matches!(
                            group.carrier,
                            SlotCarrier::Implicit | SlotCarrier::Component
                        )
                    })
                    .and_then(|idx| counts.get_mut(idx))
                {
                    let mut nested = walk.clone();
                    *count = count.saturating_add(op_branch_key_count(cx, op, &mut nested));
                }
                let _id = walk.mint();
                crate::targets::dom::artifact::create_slots_walk::advance_after_op(&mut walk, op);
            }
        }
    }

    let mut next = cx.if_branch_key;
    counts
        .iter()
        .map(|count| {
            let start = next;
            next = next.saturating_add(*count);
            start
        })
        .collect()
}

fn with_group_if_key<T, L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    group_keys: &mut [u32],
    idx: usize,
    write: impl FnOnce(&mut EmitCx<'_, L>) -> Result<T, EmitError>,
) -> Result<T, EmitError> {
    let saved = cx.if_branch_key;
    // One key start per group; a missing one keeps the current key.
    cx.if_branch_key = group_keys.get(idx).copied().unwrap_or(saved);
    let result = write(cx);
    if let Some(key) = group_keys.get_mut(idx) {
        *key = cx.if_branch_key;
    }
    cx.if_branch_key = saved;
    result
}

fn region_branch_key_count<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    region: &Region<'_>,
    walk: &mut PageWalk,
) -> u32 {
    region.ops.iter().fold(0u32, |count, op| {
        count.saturating_add(op_branch_key_count(cx, op, walk))
    })
}

fn op_branch_key_count<L: DomLinks>(cx: &EmitCx<'_, L>, op: &Op<'_>, walk: &mut PageWalk) -> u32 {
    let id = walk.mint();
    match op {
        Op::Element(element) => {
            walk.skip(element.bindings.len());
            region_branch_key_count(cx, &element.children, walk)
        }
        Op::Component(component) => {
            walk.skip_callee(&component.callee);
            walk.skip(component.bindings.len());
            region_branch_key_count(cx, &component.children, walk)
        }
        Op::If(if_op)
            if crate::targets::dom::artifact::create_slots_walk::is_slot_if(cx, id, if_op) =>
        {
            slot_if_branch_key_count(cx, if_op, walk)
        }
        Op::If(if_op) => {
            for branch in if_op.branches.iter() {
                skip_ops_for_count(walk, &branch.region.ops);
            }
            u32::try_from(if_op.branches.len()).unwrap_or(u32::MAX)
        }
        Op::And(and) => {
            skip_ops_for_count(walk, &and.region.ops);
            1
        }
        Op::For(for_op) => for_op
            .regions()
            .map(|region| region_branch_key_count(cx, region, walk))
            .sum(),
        Op::RenderExpr(host)
        | Op::RenderSlotProbeOnce(host)
        | Op::DefaultSlotValue(host)
        | Op::SlotObjectProperties(host) => {
            for part in &host.regions {
                skip_ops_for_count(walk, &part.region.ops);
            }
            0
        }
        Op::OriginalFor(for_op) => region_branch_key_count(cx, &for_op.region, walk),
        Op::Slot(slot) => {
            walk.skip(slot.bindings.len());
            region_branch_key_count(cx, &slot.fallback, walk)
        }
        Op::Text(_)
        | Op::Interpolation(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_)
        | Op::Comment(_) => 0,
    }
}

fn slot_if_branch_key_count<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    if_op: &IfOp<'_>,
    walk: &mut PageWalk,
) -> u32 {
    if_op.branches.iter().fold(0u32, |count, branch| {
        let Some(site) = first_slot_template(&branch.region) else {
            skip_ops_for_count(walk, &branch.region.ops);
            return count;
        };
        skip_ops_for_count(walk, site.before);
        let _id = walk.mint();
        walk.skip(site.element.bindings.len());
        let count = count.saturating_add(region_branch_key_count(cx, &site.element.children, walk));
        skip_ops_for_count(walk, site.after);
        count
    })
}

fn skip_ops_for_count(walk: &mut PageWalk, ops: &[Op<'_>]) {
    for op in ops {
        let _id = walk.mint();
        advance_after_op(walk, op);
    }
}
