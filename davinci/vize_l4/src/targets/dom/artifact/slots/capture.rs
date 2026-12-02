use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;

use vize_l0::String;

use crate::write::NoLinks;
use vize_l2::op::{BindingOp, ElementOp, Op, Region, TextOp};

use crate::targets::dom::artifact::children::{emit_slot_text_child, emit_slot_text_run};
use crate::targets::dom::artifact::hoist::{emit_hoisted_element, is_static_element_tree};
use crate::targets::dom::artifact::vnode::emit_array_child;
use crate::targets::dom::artifact::{EmitCx, EmitError};

/// A slot body rendered away from where it prints, with the `_cache`
/// slot numbers it wrote. The shipped codegen numbers a cache slot as it
/// prints one, so the sites travel with the piece and are re-registered
/// when it is pushed back ([`EmitCx::push_captured`]).
pub(in crate::targets::dom::artifact) struct SlotPiece<L = NoLinks> {
    text: String,
    sites: StdVec<(usize, usize, u32)>,
    /// The template links over [`SlotPiece::text`].
    links: L,
}

impl<L> SlotPiece<L> {
    pub(in crate::targets::dom::artifact) fn links(&self) -> &L {
        &self.links
    }

    pub(in crate::targets::dom::artifact) fn as_str(&self) -> &str {
        self.text.as_str()
    }

    pub(in crate::targets::dom::artifact) fn sites(&self) -> &[(usize, usize, u32)] {
        &self.sites
    }
}

pub(in crate::targets::dom::artifact) fn emit_template_pieces<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    children: &Region<'_>,
    bucket: &mut StdVec<SlotPiece<L>>,
) -> Result<(), EmitError> {
    if children.ops.iter().all(is_whitespace_text) {
        for op in children.ops.iter() {
            let _id = cx.walk.mint();
            let _ = op;
        }
        return Ok(());
    }
    if !children.ops.is_empty()
        && children
            .ops
            .iter()
            .all(|op| matches!(op, Op::Text(_) | Op::Interpolation(_)))
    {
        bucket.push(capture(cx, |cx| {
            emit_slot_text_run(cx, children.ops.as_slice())
        })?);
        return Ok(());
    }
    for op in children.ops.iter() {
        if crate::targets::dom::artifact::annotations::skip(cx, op) {
            continue;
        }
        bucket.push(capture_child(cx, op)?);
    }
    Ok(())
}

pub(in crate::targets::dom::artifact) fn capture_child<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    op: &Op<'_>,
) -> Result<SlotPiece<L>, EmitError> {
    capture(cx, |cx| emit_slot_child(cx, op))
}

pub(in crate::targets::dom::artifact) fn capture<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    write: impl FnOnce(&mut EmitCx<'_, L>) -> Result<(), EmitError>,
) -> Result<SlotPiece<L>, EmitError> {
    let start = cx.buf.code.len();
    let site_start = cx.cache_sites.len();
    let link_mark = cx.buf.link_mark();
    write(cx)?;
    let links = cx.buf.split_links(link_mark, start);
    let text = String::from(cx.buf.code.as_str().get(start..).unwrap_or_default());
    let sites = cx
        .cache_sites
        .split_off(site_start)
        .into_iter()
        .map(|(offset, order_key, slot)| (offset - start, order_key - start, slot))
        .collect();
    cx.buf.code.truncate(start);
    Ok(SlotPiece { text, sites, links })
}

fn emit_slot_child<L: DomLinks>(cx: &mut EmitCx<'_, L>, op: &Op<'_>) -> Result<(), EmitError> {
    // The lone root of a conditional `createSlots` entry is the shipped
    // `if_branch_root`: only its children are hoisted (P3-17).
    let branch_root = !is_whitespace_text(op) && core::mem::take(&mut cx.slot_if_branch_root);
    if crate::targets::dom::artifact::slot_root::emit_transition_child(cx, op)? {
        return Ok(());
    }
    match op {
        Op::Text(_) | Op::Interpolation(_) => emit_slot_text_child(cx, op),
        Op::Element(element) if branch_root && !is_slot_template(element) => {
            crate::targets::dom::artifact::vnode::emit_branch_root_element(cx, element)
        }
        Op::Element(element) if cx.hoist_static && is_static_element_tree(element, cx.is_ts) => {
            emit_hoisted_element(cx, element)
        }
        Op::Component(_) => {
            cx.slot_if_branch_root = branch_root;
            let emitted = emit_array_child(cx, op, false, false);
            cx.slot_if_branch_root = false;
            emitted
        }
        Op::Element(_)
        | Op::RenderExpr(_)
        | Op::RenderSlotProbeOnce(_)
        | Op::DefaultSlotValue(_)
        | Op::SlotObjectProperties(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_)
        | Op::Comment(_)
        | Op::If(_)
        | Op::And(_)
        | Op::For(_)
        | Op::OriginalFor(_)
        | Op::Slot(_) => emit_array_child(cx, op, false, false),
    }
}

pub(in crate::targets::dom::artifact) fn is_slot_template(element: &ElementOp<'_>) -> bool {
    element.tag == "template"
        && element
            .bindings
            .iter()
            .any(|binding| matches!(binding, BindingOp::SlotContent(_)))
}

pub(in crate::targets::dom::artifact) fn is_whitespace_text(op: &Op<'_>) -> bool {
    matches!(op, Op::Text(text) if is_whitespace(text))
}

fn is_whitespace(text: &TextOp<'_>) -> bool {
    text.content.chars().all(char::is_whitespace)
}
