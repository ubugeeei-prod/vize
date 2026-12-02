use vize_l0::ensure_sufficient_stack;
use vize_l2::op::Op;

use vize_l2::analysis::pass_facts::L2Analyses;
use vize_l2::analysis::static_facts::StaticLevel;
use vize_l2::walk::PageWalk;

pub(super) fn region_has_non_branch_foreign_props_hoist(
    walk: &mut PageWalk,
    ops: &[Op<'_>],
    facts: &L2Analyses,
    branch_root: bool,
) -> bool {
    for op in ops {
        let id = walk.mint();
        match op {
            Op::Element(element) => {
                walk.skip(element.bindings.len());
                if !branch_root
                    && id
                        .and_then(|id| facts.static_facts.get(id))
                        .is_some_and(|fact| {
                            fact.props_hoistable
                                && fact.foreign
                                && fact.level == StaticLevel::NotStatic
                        })
                {
                    super::skip_region(walk, &element.children.ops);
                    return true;
                }
                if ensure_sufficient_stack(|| {
                    region_has_non_branch_foreign_props_hoist(
                        walk,
                        &element.children.ops,
                        facts,
                        false,
                    )
                }) {
                    return true;
                }
            }
            Op::Component(component) => {
                walk.skip_callee(&component.callee);
                walk.skip(component.bindings.len());
                if ensure_sufficient_stack(|| {
                    region_has_non_branch_foreign_props_hoist(
                        walk,
                        &component.children.ops,
                        facts,
                        false,
                    )
                }) {
                    return true;
                }
            }
            Op::If(if_op) => {
                for branch in if_op.branches.iter() {
                    if ensure_sufficient_stack(|| {
                        region_has_non_branch_foreign_props_hoist(
                            walk,
                            &branch.region.ops,
                            facts,
                            true,
                        )
                    }) {
                        return true;
                    }
                }
            }
            Op::And(and) => {
                if ensure_sufficient_stack(|| {
                    region_has_non_branch_foreign_props_hoist(walk, &and.region.ops, facts, true)
                }) {
                    return true;
                }
            }
            Op::For(for_op) => {
                if ensure_sufficient_stack(|| {
                    region_has_non_branch_foreign_props_hoist(
                        walk,
                        &for_op.region.ops,
                        facts,
                        false,
                    ) || for_op.empty_region().is_some_and(|empty| {
                        region_has_non_branch_foreign_props_hoist(walk, &empty.ops, facts, true)
                    })
                }) {
                    return true;
                }
            }
            Op::OriginalFor(for_op) => {
                if ensure_sufficient_stack(|| {
                    region_has_non_branch_foreign_props_hoist(
                        walk,
                        &for_op.region.ops,
                        facts,
                        false,
                    )
                }) {
                    return true;
                }
            }
            Op::Slot(slot) => {
                walk.skip(slot.bindings.len());
                if ensure_sufficient_stack(|| {
                    region_has_non_branch_foreign_props_hoist(
                        walk,
                        &slot.fallback.ops,
                        facts,
                        false,
                    )
                }) {
                    return true;
                }
            }
            Op::RenderExpr(host)
            | Op::RenderSlotProbeOnce(host)
            | Op::DefaultSlotValue(host)
            | Op::SlotObjectProperties(host) => {
                for part in &host.regions {
                    super::skip_region(walk, &part.region.ops);
                }
            }
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_) => {}
        }
    }
    false
}
