//! Element-tree walks over an L2 artifact.
//!
//! Scopes are regions in L2; the element tree the facade presents keeps the
//! authored carriers visible: a `ui.if` branch or `ui.for` region unwrapped
//! from a `<template>` surfaces that template (read off L1) around its region.

use super::{L2ElementOp, L2Markup};
use crate::markup::element::MarkupElement;
use vize_l0::Span;
use vize_l2::op::Op;

/// One step of a region walk: an element to enter (and later exit), or an
/// unwrapped `<template>` carrier around a scope region.
pub(in crate::markup) enum L2Step<'a> {
    /// An element-shaped op (or a carrier) and the region it owns.
    Element(MarkupElement<'a>, &'a [Op<'a>]),
    /// Region content with no authored carrier.
    Region(&'a [Op<'a>]),
}

/// The step a scope region contributes: its unwrapped carrier when L1
/// records one, the bare region otherwise.
pub(in crate::markup) fn scope_region<'a>(
    doc: &'a L2Markup<'a>,
    span: Span,
    region: &'a [Op<'a>],
) -> L2Step<'a> {
    match doc.unwrapped_carrier(span, region) {
        Some(carrier) => L2Step::Element(
            MarkupElement::from_l2_carrier(carrier, doc, region, span),
            region,
        ),
        None => L2Step::Region(region),
    }
}

/// Walk every element of `doc` in tree order, calling `enter` / `exit`.
pub(in crate::markup) fn walk_tree<'a>(
    doc: &'a L2Markup<'a>,
    enter: &mut impl FnMut(MarkupElement<'a>),
    exit: &mut impl FnMut(MarkupElement<'a>),
) {
    walk_region(doc, &doc.root.ops, enter, exit);
}

fn walk_step<'a>(
    doc: &'a L2Markup<'a>,
    step: L2Step<'a>,
    enter: &mut impl FnMut(MarkupElement<'a>),
    exit: &mut impl FnMut(MarkupElement<'a>),
) {
    match step {
        L2Step::Element(element, region) => {
            enter(element);
            walk_region(doc, region, enter, exit);
            exit(element);
        }
        L2Step::Region(region) => walk_region(doc, region, enter, exit),
    }
}

fn walk_region<'a>(
    doc: &'a L2Markup<'a>,
    ops: &'a [Op<'a>],
    enter: &mut impl FnMut(MarkupElement<'a>),
    exit: &mut impl FnMut(MarkupElement<'a>),
) {
    for op in ops {
        match op {
            Op::Element(_) | Op::Component(_) | Op::Slot(_) => {
                let Some(element) = L2ElementOp::from_op(op) else {
                    continue;
                };
                let step =
                    L2Step::Element(MarkupElement::from_l2(element, doc), element.children());
                walk_step(doc, step, enter, exit);
            }
            Op::If(if_op) => {
                for branch in if_op.branches.iter() {
                    let step = scope_region(doc, branch.span, &branch.region.ops);
                    walk_step(doc, step, enter, exit);
                }
            }
            Op::And(and) => {
                let step = scope_region(doc, and.span, &and.region.ops);
                walk_step(doc, step, enter, exit);
            }
            Op::RenderExpr(host)
            | Op::RenderSlotProbeOnce(host)
            | Op::DefaultSlotValue(host)
            | Op::SlotObjectProperties(host) => {
                // Host control flow is unknown; these are owned lazy regions.
                for region in &host.regions {
                    walk_region(doc, &region.region.ops, enter, exit);
                }
            }
            Op::For(for_op) => {
                let step = scope_region(doc, for_op.span, &for_op.region.ops);
                walk_step(doc, step, enter, exit);
                if let Some(empty) = for_op.empty_region() {
                    walk_region(doc, &empty.ops, enter, exit);
                }
            }
            Op::OriginalFor(for_op) => {
                let step = scope_region(doc, for_op.span, &for_op.region.ops);
                walk_step(doc, step, enter, exit);
            }
            Op::Text(_)
            | Op::Interpolation(_)
            | Op::ChildValue(_)
            | Op::SlotProbeLate(_)
            | Op::SlotProbeOnce(_)
            | Op::Comment(_) => {}
        }
    }
}
