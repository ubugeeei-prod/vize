//! The template-complexity pass's region recursion: one pre-order visit
//! in page order, carrying the nesting depth down as an inherited
//! attribute. The rules are `complexity-metrics.md`'s; each arm below
//! names the rule it implements.

use crate::op::{AndOp, BindingOp, DynamicName, ForOp, IfOp, Op};
use crate::walk::PageWalk;
use vize_l0::ensure_sufficient_stack;
use vize_l0::id::NodeId;

mod callee;
pub(in crate::analysis) use callee::component_bindings;

use super::expr::score;
use super::{ComplexityAnalysis, Contribution, DecisionKind};

/// Visit one region whose ops stand at nesting `depth`.
pub(super) fn visit_region(
    walk: &mut PageWalk,
    ops: &[Op<'_>],
    depth: u32,
    facts: &mut ComplexityAnalysis,
) {
    ensure_sufficient_stack(|| visit_region_guarded(walk, ops, depth, facts));
}

fn visit_region_guarded(
    walk: &mut PageWalk,
    ops: &[Op<'_>],
    depth: u32,
    facts: &mut ComplexityAnalysis,
) {
    for op in ops {
        let id = walk.mint();
        match op {
            Op::Element(element) => {
                let inner = owner_bindings(walk, &element.bindings, depth, facts);
                visit_nested(walk, &element.children.ops, inner, facts);
            }
            Op::Component(component) => {
                let inner = component_bindings(walk, component, depth, facts);
                visit_nested(walk, &component.children.ops, inner, facts);
            }
            Op::Text(_) | Op::Comment(_) => {}
            Op::Interpolation(interpolation)
            | Op::ChildValue(interpolation)
            | Op::SlotProbeLate(interpolation)
            | Op::SlotProbeOnce(interpolation) => {
                score(interpolation.expression, id, depth, facts);
            }
            Op::If(if_op) => visit_if(walk, if_op, id, depth, facts),
            Op::And(and) => visit_and(walk, and, id, depth, facts),
            Op::RenderExpr(host)
            | Op::RenderSlotProbeOnce(host)
            | Op::DefaultSlotValue(host)
            | Op::SlotObjectProperties(host) => {
                score(host.expression, id, depth, facts);
                for region in &host.regions {
                    visit_nested(walk, &region.region.ops, depth, facts);
                }
            }
            Op::For(for_op) => {
                // Rule `for`: one decision (continue or exit), a structure.
                // The source evaluates once, outside the repeated body.
                control::structure!(
                    for_op.binding.source.span(),
                    DecisionKind::For,
                    id,
                    depth,
                    facts
                );
                score(for_op.binding.source, id, depth, facts);
                visit_nested(walk, &for_op.region.ops, depth + 1, facts);
                if for_op.host.is_some() {
                    visit_empty(walk, for_op, depth, facts);
                }
            }
            Op::OriginalFor(for_op) => {
                // The original head remains File-qualified; score only real structure.
                control::structure!(for_op.span, DecisionKind::For, id, depth, facts);
                visit_nested(walk, &for_op.region.ops, depth + 1, facts);
            }
            Op::Slot(slot) => {
                // An outlet's fallback is not a decision of this template
                // (the parent chooses), so it neither counts nor nests.
                if let DynamicName::Dynamic(name) = slot.name {
                    score(name, id, depth, facts);
                }
                let _ = owner_bindings(walk, &slot.bindings, depth, facts);
                visit_nested(walk, &slot.fallback.ops, depth, facts);
            }
        }
    }
}

/// Enter a region at `depth`, recording the deepest depth reached.
fn visit_nested(walk: &mut PageWalk, ops: &[Op<'_>], depth: u32, facts: &mut ComplexityAnalysis) {
    if ops.is_empty() {
        return;
    }
    // Most regions stand no deeper than one already seen: store only a new depth.
    if facts.max_nesting < depth {
        facts.max_nesting = depth;
    }
    visit_region(walk, ops, depth, facts);
}

/// A host loop's `@empty` stands at the loop's own depth. Kept out of line:
/// templates never reach it.
#[inline(never)]
fn visit_empty(
    walk: &mut PageWalk,
    for_op: &ForOp<'_>,
    depth: u32,
    facts: &mut ComplexityAnalysis,
) {
    if let Some(empty) = for_op.empty_region() {
        visit_nested(walk, &empty.ops, depth, facts);
    }
}

/// `left && <region>` decides like a one-branch `if`. Kept out of line:
/// templates never reach it.
#[inline(never)]
fn visit_and(
    walk: &mut PageWalk,
    and: &AndOp<'_>,
    id: Option<NodeId>,
    depth: u32,
    facts: &mut ComplexityAnalysis,
) {
    control::structure!(and.left.span(), DecisionKind::If, id, depth, facts);
    score(and.left, id, depth, facts);
    visit_nested(walk, &and.region.ops, depth + 1, facts);
}

/// Rules `if` / `else-if` / `else`. Every condition is one decision, so
/// the `ui.if` contributes exactly "each branch beyond the first, plus one
/// without a `v-else`": the conditions are attributed where they stand.
fn visit_if(
    walk: &mut PageWalk,
    if_op: &IfOp<'_>,
    id: Option<NodeId>,
    depth: u32,
    facts: &mut ComplexityAnalysis,
) {
    for (index, branch) in if_op.branches.iter().enumerate() {
        control::branch!(branch, index, id, depth, facts);
        visit_nested(walk, &branch.region.ops, depth + 1, facts);
    }
}

/// Score an owner's attached bindings (each minted in page order) and
/// return the depth its children stand at: one deeper when the owner
/// carries a scoped slot (rule `scoped-slot`), else `depth`.
#[inline(always)]
fn owner_bindings(
    walk: &mut PageWalk,
    bindings: &[BindingOp<'_>],
    depth: u32,
    facts: &mut ComplexityAnalysis,
) -> u32 {
    // Static owners have no attached ids or expressions to visit. Keep this
    // branch in the caller instead of entering the full binding dispatcher.
    if bindings.is_empty() {
        depth
    } else {
        score_bindings(walk, bindings, depth, facts)
    }
}

fn score_bindings(
    walk: &mut PageWalk,
    bindings: &[BindingOp<'_>],
    depth: u32,
    facts: &mut ComplexityAnalysis,
) -> u32 {
    let mut scoped = false;
    for binding in bindings {
        let id = walk.mint_attached();
        scoped |= score_binding(binding, id, depth, facts);
    }
    if scoped { depth + 1 } else { depth }
}

#[inline]
fn score_binding(
    binding: &BindingOp<'_>,
    id: Option<NodeId>,
    depth: u32,
    facts: &mut ComplexityAnalysis,
) -> bool {
    let mut scoped = false;
    match binding {
        BindingOp::Bind(bind) => {
            dynamic_name(bind.name, id, depth, facts);
            if let Some(value) = bind.value {
                score(value, id, depth, facts);
            }
        }
        BindingOp::On(on) => {
            dynamic_name(on.name, id, depth, facts);
            if let Some(handler) = on.expression() {
                score(handler, id, depth, facts);
            }
        }
        BindingOp::Model(model) => {
            // The write side is the same authored text as the read.
            dynamic_name(model.argument, id, depth, facts);
            score(model.contract.read, id, depth, facts);
        }
        BindingOp::SlotContent(content) => {
            dynamic_name(content.name, id, depth, facts);
            if content.params.is_some() {
                scoped |= scoped_slot(content.span, id, depth, facts);
            }
        }
        BindingOp::VueSlotScope(scope) => {
            if scope.params.is_some() {
                scoped |= scoped_slot(scope.span, id, depth, facts);
            }
        }
        BindingOp::VueDirective(directive) => {
            dynamic_name(directive.argument, id, depth, facts);
            if let Some(value) = directive.value {
                score(value, id, depth, facts);
            }
        }
        BindingOp::SlotsObject(object) => score(object.value, id, depth, facts),
        BindingOp::VueSync(sync) => score(sync.value, id, depth, facts),
        BindingOp::VueMemo(memo) => score(memo.value, id, depth, facts),
        BindingOp::VueShow(show) => score(show.value, id, depth, facts),
        BindingOp::VueHtml(html) => {
            if let Some(value) = html.value {
                score(value, id, depth, facts);
            }
        }
        BindingOp::VueText(text) => {
            if let Some(value) = text.value {
                score(value, id, depth, facts);
            }
        }
        // Style-block binds are not template control flow; the
        // one-shot and cloak markers carry no expression.
        BindingOp::VueCssBind(_) | BindingOp::VueOnce(_) | BindingOp::VueCloak(_) => {}
    }
    scoped
}

fn dynamic_name(
    name: Option<DynamicName<'_>>,
    id: Option<NodeId>,
    depth: u32,
    facts: &mut ComplexityAnalysis,
) {
    if let Some(DynamicName::Dynamic(expr)) = name {
        score(expr, id, depth, facts);
    }
}

/// Rule `scoped-slot`: recorded for the breakdown, no increment.
fn scoped_slot(
    span: vize_l0::Span,
    id: Option<NodeId>,
    depth: u32,
    facts: &mut ComplexityAnalysis,
) -> bool {
    facts.push(Contribution {
        span,
        kind: DecisionKind::ScopedSlot,
        op: id,
        nesting: depth,
        cyclomatic: 0,
        cognitive: 0,
    });
    true
}

mod control;

#[cfg(any(test, feature = "composed-template-analysis"))]
#[inline(always)]
pub(in crate::analysis) fn observed_bindings(
    walk: &mut PageWalk,
    bindings: &[BindingOp<'_>],
    depth: u32,
    facts: &mut ComplexityAnalysis,
) -> u32 {
    owner_bindings(walk, bindings, depth, facts)
}

#[cfg(any(test, feature = "composed-template-analysis"))]
pub(in crate::analysis) use control::{score_branch, score_structure};
