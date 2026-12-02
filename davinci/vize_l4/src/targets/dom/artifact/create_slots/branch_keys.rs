use crate::targets::dom::artifact::buf::DomLinks;
use vize_l2::op::{IfOp, Op, Region};

use crate::targets::dom::artifact::create_slots_walk::{
    advance_after_op, first_slot_template, is_slot_for, is_slot_if, slot_template_content,
};
use crate::targets::dom::artifact::slots::is_whitespace_text;
use crate::targets::dom::artifact::{EmitCx, EmitError};
use vize_l2::walk::PageWalk;

pub(super) fn peek_id<L: DomLinks>(cx: &EmitCx<'_, L>) -> Option<vize_l0::id::NodeId> {
    let mut walk = cx.walk.clone();
    walk.mint()
}

pub(super) fn with_branch_key<T, L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    next_key: &mut u32,
    write: impl FnOnce(&mut EmitCx<'_, L>) -> Result<T, EmitError>,
) -> Result<T, EmitError> {
    let saved = cx.if_branch_key;
    cx.if_branch_key = *next_key;
    let result = write(cx);
    *next_key = cx.if_branch_key;
    cx.if_branch_key = saved;
    result
}

pub(super) fn default_branch_key_count<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    children: &Region<'_>,
) -> u32 {
    let mut walk = cx.walk.clone();
    let skip_ws = children
        .ops
        .iter()
        .any(|op| !matches!(op, Op::Text(_) | Op::Interpolation(_)));
    children.ops.iter().fold(0u32, |count, op| {
        let mut probe = walk.clone();
        let Some(id) = probe.mint() else {
            return count;
        };
        let is_entry = match op {
            Op::If(if_op) => is_slot_if(cx, Some(id), if_op),
            Op::For(for_op) => is_slot_for(cx, Some(id), for_op),
            Op::Element(element) => slot_template_content(element).is_some(),
            _ => false,
        };
        advance_after_op(&mut walk, op);
        if (skip_ws && is_whitespace_text(op)) || is_entry {
            count
        } else {
            let mut nested = walk.clone();
            count.saturating_add(op_branch_key_count(cx, op, &mut nested))
        }
    })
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
        Op::If(if_op) if is_slot_if(cx, id, if_op) => slot_if_branch_key_count(cx, if_op, walk),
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
