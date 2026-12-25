use vize_shared_lib::Span;

use crate::op::{EffectId, EffectScope, L3Ir, Op, OpId, Region, RegionId};

pub(super) fn contains(owner: Span, child: Span) -> bool {
    owner.start <= child.start && child.end <= owner.end
}

/// The program with each table's density decided once. When every id equals
/// its position (as the L3 producers mint them), ids are unique and the first
/// record with an id is the one at that index; otherwise lookups scan for the
/// first record, exactly as before.
pub(super) struct Tables<'p, 'a> {
    l3ir: &'p L3Ir<'a>,
    pub(super) dense_ops: bool,
    pub(super) dense_regions: bool,
    pub(super) dense_effects: bool,
    decreasing_parents: bool,
}

impl<'p, 'a> Tables<'p, 'a> {
    pub(super) fn new(l3ir: &'p L3Ir<'a>) -> Self {
        // Fold both properties in the existing density scan. A separate
        // parent-order walk costs measurable time on wide, shallow graphs.
        let mut decreasing_parents = true;
        let dense_regions = l3ir.regions.iter().enumerate().all(|(i, region)| {
            decreasing_parents &= region.parent.is_none_or(|parent| parent < region.id);
            region.id.index() as usize == i
        });
        Self {
            l3ir,
            dense_ops: (l3ir.ops.iter().enumerate()).all(|(i, op)| op.id.index() as usize == i),
            dense_regions,
            dense_effects: (l3ir.effects.iter().enumerate())
                .all(|(i, effect)| effect.id.index() as usize == i),
            // A strictly decreasing id chain cannot cycle. Native lowering
            // mints parents before children. Prove that once instead of
            // walking every ancestor again for every nested region.
            // A sparse table may have stopped the scan early; retain the
            // general cycle check unless every original row was inspected.
            decreasing_parents: dense_regions && decreasing_parents,
        }
    }
}

impl<'a> core::ops::Deref for Tables<'_, 'a> {
    type Target = L3Ir<'a>;

    fn deref(&self) -> &L3Ir<'a> {
        self.l3ir
    }
}

pub(super) fn op<'t>(program: &'t Tables<'_, '_>, id: OpId) -> Option<&'t Op> {
    program.ops.get(op_index(program, id)?)
}

pub(super) fn op_index(program: &Tables<'_, '_>, id: OpId) -> Option<usize> {
    if program.dense_ops {
        let index = id.index() as usize;
        return (index < program.ops.len()).then_some(index);
    }
    program.ops.iter().position(|op| op.id == id)
}

pub(super) fn region<'t>(program: &'t Tables<'_, '_>, id: RegionId) -> Option<&'t Region> {
    if program.dense_regions {
        return program.regions.get(id.index() as usize);
    }
    program.regions.iter().find(|region| region.id == id)
}

pub(super) fn effect_scope<'t>(
    program: &'t Tables<'_, '_>,
    id: EffectId,
) -> Option<&'t EffectScope> {
    if program.dense_effects {
        return program.effects.get(id.index() as usize);
    }
    program.effects.iter().find(|effect| effect.id == id)
}

pub(super) fn region_has_cycle(program: &Tables<'_, '_>, start: RegionId) -> bool {
    if program.decreasing_parents {
        return false;
    }
    let mut current = region(program, start).and_then(|region| region.parent);
    let mut steps = 0usize;
    while let Some(id) = current {
        if id == start {
            return true;
        }
        steps += 1;
        if steps > program.regions.len() {
            return true;
        }
        current = region(program, id).and_then(|region| region.parent);
    }
    false
}

pub(super) fn region_is_or_descendant(
    program: &Tables<'_, '_>,
    child: RegionId,
    ancestor: RegionId,
) -> bool {
    let mut current = Some(child);
    let mut steps = 0usize;
    while let Some(id) = current {
        if id == ancestor {
            return true;
        }
        steps += 1;
        if steps > program.regions.len() {
            return false;
        }
        current = region(program, id).and_then(|region| region.parent);
    }
    false
}

pub(super) fn op_inside_region(program: &Tables<'_, '_>, id: OpId, ancestor: RegionId) -> bool {
    op(program, id)
        .map(|op| region_is_or_descendant(program, op.region, ancestor))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests;
