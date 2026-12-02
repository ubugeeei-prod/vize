//! Legacy static-cache gate for child-list emission.
//!
//! The shipped codegen enables `_cache[n]` static vnode reuse when the
//! transform produced any root hoist. L2 realizes hoists directly during emit,
//! so this pre-walk reconstructs the old `!root.hoists.is_empty()` gate from
//! page-order ids plus `StaticAnalysis`.

mod foreign_props;

use vize_l0::ensure_sufficient_stack;
use vize_l0::side_table::SideTable;
use vize_l2::op::{ComponentOp, ElementOp, Op, Region};

use vize_l2::analysis::fragment_facts::BranchFragments;
use vize_l2::analysis::pass_facts::L2Analyses;
use vize_l2::analysis::static_facts::{StaticAnalysis, StaticLevel};
use vize_l2::walk::PageWalk;

pub(super) fn enabled(
    root: &Region<'_>,
    facts: &L2Analyses,
    wrappers: &SideTable<BranchFragments>,
    allow_component_props_hoist: bool,
) -> bool {
    let mut walk = PageWalk::new();
    region_has_legacy_hoist(
        &mut walk,
        &root.ops,
        facts,
        wrappers,
        true,
        false,
        allow_component_props_hoist,
    ) || {
        let mut walk = PageWalk::new();
        foreign_props::region_has_non_branch_foreign_props_hoist(&mut walk, &root.ops, facts, false)
    }
}

fn region_has_legacy_hoist(
    walk: &mut PageWalk,
    ops: &[Op<'_>],
    facts: &L2Analyses,
    wrappers: &SideTable<BranchFragments>,
    is_root: bool,
    hoist_static_vnodes: bool,
    allow_component_props_hoist: bool,
) -> bool {
    for op in ops {
        if op_has_legacy_hoist(
            walk,
            op,
            facts,
            wrappers,
            is_root,
            hoist_static_vnodes,
            allow_component_props_hoist,
        ) {
            return true;
        }
    }
    false
}

fn op_has_legacy_hoist(
    walk: &mut PageWalk,
    op: &Op<'_>,
    facts: &L2Analyses,
    wrappers: &SideTable<BranchFragments>,
    is_root: bool,
    hoist_static_vnodes: bool,
    allow_component_props_hoist: bool,
) -> bool {
    let id = walk.mint();
    match op {
        Op::Element(element) => {
            walk.skip(element.bindings.len());
            let Some(fact) = id.and_then(|id| facts.static_facts.get(id)).copied() else {
                skip_region(walk, &element.children.ops);
                return false;
            };
            element_has_legacy_hoist(
                walk,
                element,
                fact,
                facts,
                wrappers,
                ElementHoistContext {
                    is_root,
                    hoist_static_vnodes,
                    allow_component_props_hoist,
                },
            )
        }
        Op::Component(component) => {
            walk.skip_callee(&component.callee);
            walk.skip(component.bindings.len());
            let fact = id.and_then(|id| facts.static_facts.get(id)).copied();
            component_has_legacy_hoist(
                walk,
                component,
                fact,
                facts,
                wrappers,
                allow_component_props_hoist,
            )
        }
        Op::If(if_op) => if_op.branches.iter().any(|branch| {
            branch_roots_have_legacy_hoist(
                walk,
                &branch.region.ops,
                facts,
                wrappers,
                allow_component_props_hoist,
            )
        }),
        Op::And(and) => branch_roots_have_legacy_hoist(
            walk,
            &and.region.ops,
            facts,
            wrappers,
            allow_component_props_hoist,
        ),
        Op::For(for_op) => {
            for_children_have_legacy_hoist(
                walk,
                &for_op.region.ops,
                facts,
                wrappers,
                allow_component_props_hoist,
            ) || for_op.empty_region().is_some_and(|empty| {
                branch_roots_have_legacy_hoist(
                    walk,
                    &empty.ops,
                    facts,
                    wrappers,
                    allow_component_props_hoist,
                )
            })
        }
        Op::OriginalFor(for_op) => for_children_have_legacy_hoist(
            walk,
            &for_op.region.ops,
            facts,
            wrappers,
            allow_component_props_hoist,
        ),
        Op::Slot(slot) => {
            walk.skip(slot.bindings.len());
            skip_region(walk, &slot.fallback.ops);
            false
        }
        Op::RenderExpr(host)
        | Op::RenderSlotProbeOnce(host)
        | Op::DefaultSlotValue(host)
        | Op::SlotObjectProperties(host) => {
            for part in &host.regions {
                skip_region(walk, &part.region.ops);
            }
            false
        }
        Op::Text(_)
        | Op::Interpolation(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_)
        | Op::Comment(_) => false,
    }
}

struct ElementHoistContext {
    is_root: bool,
    hoist_static_vnodes: bool,
    allow_component_props_hoist: bool,
}

fn element_has_legacy_hoist(
    walk: &mut PageWalk,
    element: &ElementOp<'_>,
    fact: StaticAnalysis,
    facts: &L2Analyses,
    wrappers: &SideTable<BranchFragments>,
    context: ElementHoistContext,
) -> bool {
    match fact.level {
        StaticLevel::FullyStatic => {
            if context.is_root && fact.props_hoistable {
                return true;
            }
            if context.hoist_static_vnodes {
                return true;
            }
            skip_region(walk, &element.children.ops);
            false
        }
        StaticLevel::HasDynamicText => {
            if context.is_root && fact.props_hoistable {
                return true;
            }
            skip_region(walk, &element.children.ops);
            false
        }
        StaticLevel::NotStatic => {
            if fact.props_hoistable && (fact.foreign || fact.nested_static) {
                return true;
            }
            let child_hoist_static_vnodes =
                context.hoist_static_vnodes || !element.bindings.is_empty();
            ensure_sufficient_stack(|| {
                region_has_legacy_hoist(
                    walk,
                    &element.children.ops,
                    facts,
                    wrappers,
                    false,
                    child_hoist_static_vnodes,
                    context.allow_component_props_hoist,
                )
            })
        }
    }
}

fn component_has_legacy_hoist(
    walk: &mut PageWalk,
    component: &ComponentOp<'_>,
    fact: Option<StaticAnalysis>,
    facts: &L2Analyses,
    wrappers: &SideTable<BranchFragments>,
    allow_component_props_hoist: bool,
) -> bool {
    if allow_component_props_hoist
        && fact.is_some_and(|fact| fact.props_hoistable && (fact.foreign || fact.nested_static))
    {
        return true;
    }
    ensure_sufficient_stack(|| {
        region_has_legacy_hoist(
            walk,
            &component.children.ops,
            facts,
            wrappers,
            false,
            true,
            allow_component_props_hoist,
        )
    })
}

fn branch_roots_have_legacy_hoist(
    walk: &mut PageWalk,
    ops: &[Op<'_>],
    facts: &L2Analyses,
    wrappers: &SideTable<BranchFragments>,
    allow_component_props_hoist: bool,
) -> bool {
    // A single child is the branch block itself, under `<template v-if>` too;
    // only the children of a fragment branch are hoisted whole.
    let fragment_branch = ops.len() != 1;
    for op in ops {
        let id = walk.mint();
        match op {
            Op::Element(element) => {
                walk.skip(element.bindings.len());
                // A conditional named-slot template keeps its carrier in L2.
                // Its lone rendered child is the branch root; the shipped
                // hoist walk only visits that root's descendants, not its
                // props or VNode. Counting those props enables `_cache` even
                // when the legacy transform emitted no hoist at all.
                if super::slots::is_slot_template(element)
                    && slot_template_lone_branch_root(&element.children.ops)
                {
                    if slot_branch_root_descendants_have_legacy_hoist(
                        walk,
                        &element.children.ops,
                        facts,
                        wrappers,
                        allow_component_props_hoist,
                    ) {
                        return true;
                    }
                    continue;
                }
                if fragment_branch
                    && id
                        .and_then(|id| facts.static_facts.get(id))
                        .is_some_and(|fact| fact.level == StaticLevel::FullyStatic)
                {
                    skip_region(walk, &element.children.ops);
                    return true;
                }
                if ensure_sufficient_stack(|| {
                    region_has_legacy_hoist(
                        walk,
                        &element.children.ops,
                        facts,
                        wrappers,
                        false,
                        true,
                        allow_component_props_hoist,
                    )
                }) {
                    return true;
                }
            }
            Op::Component(component) => {
                walk.skip_callee(&component.callee);
                walk.skip(component.bindings.len());
                if ensure_sufficient_stack(|| {
                    region_has_legacy_hoist(
                        walk,
                        &component.children.ops,
                        facts,
                        wrappers,
                        false,
                        true,
                        allow_component_props_hoist,
                    )
                }) {
                    return true;
                }
            }
            _ => skip_op_after_mint(walk, op),
        }
    }
    false
}

fn slot_template_lone_branch_root(ops: &[Op<'_>]) -> bool {
    let mut rendered = ops
        .iter()
        .filter(|op| !super::slots::is_whitespace_text(op));
    match (rendered.next(), rendered.next()) {
        (Some(Op::Component(_)), None) => true,
        (Some(Op::Element(element)), None) => element.tag != "template",
        _ => false,
    }
}

fn slot_branch_root_descendants_have_legacy_hoist(
    walk: &mut PageWalk,
    ops: &[Op<'_>],
    facts: &L2Analyses,
    wrappers: &SideTable<BranchFragments>,
    allow_component_props_hoist: bool,
) -> bool {
    for op in ops {
        let _id = walk.mint();
        match op {
            Op::Element(element) => {
                walk.skip(element.bindings.len());
                if ensure_sufficient_stack(|| {
                    region_has_legacy_hoist(
                        walk,
                        &element.children.ops,
                        facts,
                        wrappers,
                        false,
                        true,
                        allow_component_props_hoist,
                    )
                }) {
                    return true;
                }
            }
            Op::Component(component) => {
                walk.skip_callee(&component.callee);
                walk.skip(component.bindings.len());
                if ensure_sufficient_stack(|| {
                    region_has_legacy_hoist(
                        walk,
                        &component.children.ops,
                        facts,
                        wrappers,
                        false,
                        true,
                        allow_component_props_hoist,
                    )
                }) {
                    return true;
                }
            }
            _ => skip_op_after_mint(walk, op),
        }
    }
    false
}

fn for_children_have_legacy_hoist(
    walk: &mut PageWalk,
    ops: &[Op<'_>],
    facts: &L2Analyses,
    wrappers: &SideTable<BranchFragments>,
    allow_component_props_hoist: bool,
) -> bool {
    match ops {
        [Op::Element(element)] => {
            let id = walk.mint();
            walk.skip(element.bindings.len());
            if id
                .and_then(|id| facts.static_facts.get(id))
                .is_some_and(|fact| fact.props_hoistable)
            {
                return true;
            }
            ensure_sufficient_stack(|| {
                region_has_legacy_hoist(
                    walk,
                    &element.children.ops,
                    facts,
                    wrappers,
                    false,
                    true,
                    allow_component_props_hoist,
                )
            })
        }
        [Op::Component(component)] => {
            let id = walk.mint();
            walk.skip_callee(&component.callee);
            walk.skip(component.bindings.len());
            if allow_component_props_hoist
                && id
                    .and_then(|id| facts.static_facts.get(id))
                    .is_some_and(|fact| fact.props_hoistable)
            {
                return true;
            }
            ensure_sufficient_stack(|| {
                region_has_legacy_hoist(
                    walk,
                    &component.children.ops,
                    facts,
                    wrappers,
                    false,
                    true,
                    allow_component_props_hoist,
                )
            })
        }
        _ => region_has_legacy_hoist(
            walk,
            ops,
            facts,
            wrappers,
            false,
            true,
            allow_component_props_hoist,
        ),
    }
}

fn skip_region(walk: &mut PageWalk, ops: &[Op<'_>]) {
    for op in ops {
        let _id = walk.mint();
        skip_op_after_mint(walk, op);
    }
}

fn skip_op_after_mint(walk: &mut PageWalk, op: &Op<'_>) {
    super::create_slots_walk::advance_after_op(walk, op);
}
