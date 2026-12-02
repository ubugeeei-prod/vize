//! Template root fragments: empty → `null`, a unique non-compound
//! root stays a block / leaf, and multiple children (or one compound
//! interpolation, which L2 merged and codegen walks as separate L1
//! children) wrap in
//! `_createElementBlock(_Fragment, …, 64 /* STABLE_FRAGMENT */)`.

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l0::PatchFlags;
use vize_l2::expr::{ExprRef, OpaqueReason};
use vize_l2::op::{InterpolationOp, Op, Region};

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::buf::Buf;
use super::children::{
    emit_comment_vnode, emit_create_text_vnode, emit_dynamic_part, emit_interpolation,
    emit_plain_text_vnode, emit_raw_interpolation_or_refuse, emit_to_display_string,
    is_empty_interpolation,
};
use super::helper::Helper;
use super::prefix::Site;
use super::slots::is_whitespace_text;
use super::style_carrier;
use super::vnode;

pub(super) fn root_needs_fragment(root: &Region<'_>) -> bool {
    let mut count = 0u32;
    let mut compound = false;
    for op in root.ops.iter() {
        if style_carrier::is_carrier(op) || super::annotations::is_annotation(op) {
            continue;
        }
        if is_whitespace_text(op) {
            continue;
        }
        count = count.saturating_add(1);
        compound |= is_compound(op);
    }
    count > 1 || (count == 1 && compound)
}

pub(super) fn prefer_root_fragment(buf: &mut Buf, root: &Region<'_>) {
    if !root_needs_fragment(root) {
        return;
    }
    buf.prefer(Helper::OpenBlock);
    buf.prefer(Helper::CreateElementBlock);
    buf.prefer(Helper::Fragment);
}

pub(super) fn emit_root<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    root: &Region<'_>,
) -> Result<(), EmitError> {
    if root_needs_fragment(root) {
        return emit_fragment(cx, root);
    }
    let mut found = false;
    for op in root.ops.iter() {
        if super::annotations::skip(cx, op) {
            continue;
        }
        if let Op::Element(element) = op
            && style_carrier::is_carrier_element(element)
        {
            style_carrier::skip_carrier(cx, element);
            continue;
        }
        if is_whitespace_text(op) {
            let _id = cx.walk.mint();
            continue;
        }
        if found {
            return Err(EmitError::unsupported_op(
                Reason::TextRunContainsNonText,
                op,
            ));
        }
        found = true;
        emit_unique(cx, op)?;
    }
    if found {
        Ok(())
    } else {
        cx.buf.push("null");
        Ok(())
    }
}

fn emit_unique<L: DomLinks>(cx: &mut EmitCx<'_, L>, op: &Op<'_>) -> Result<(), EmitError> {
    match op {
        Op::RenderExpr(host) => {
            let _id = cx.walk.mint();
            super::render_expr::emit(cx, host)
        }
        Op::ChildValue(child) => {
            let _id = cx.walk.mint();
            super::children::emit_child_value(cx, child)
        }
        Op::SlotProbeLate(child) => {
            let _id = cx.walk.mint();
            super::render_expr::probe::late(cx, child)
        }
        Op::SlotProbeOnce(child) => {
            let _id = cx.walk.mint();
            super::render_expr::probe::once(cx, child)
        }
        Op::RenderSlotProbeOnce(host) => {
            let _id = cx.walk.mint();
            super::render_expr::probe::render_once(cx, host)
        }
        Op::DefaultSlotValue(host) => {
            let _id = cx.walk.mint();
            super::render_expr::emit_retained(
                cx,
                host,
                vize_l2::op::render_expr::RetainedSlotRole::DefaultValue,
            )
        }
        Op::SlotObjectProperties(host) => {
            let _id = cx.walk.mint();
            super::render_expr::emit_object_value(cx, host)
        }
        Op::Text(_) => emit_create_text_vnode(cx, core::slice::from_ref(op)),
        Op::Interpolation(interp) => {
            let id = cx.walk.mint();
            emit_interpolation(cx, interp, id)
        }
        Op::Comment(comment) => {
            let _id = cx.walk.mint();
            emit_comment_vnode(cx, comment);
            Ok(())
        }
        Op::Element(element) => {
            let _id = cx.walk.mint();
            cx.walk.skip(element.bindings.len());
            vnode::emit_unique_element(cx, element, _id)
        }
        Op::Component(component) => {
            let id = cx.walk.mint();
            cx.walk.skip_callee(&component.callee);
            cx.walk.skip(component.bindings.len());
            super::component::emit_root(cx, component, id)
        }
        Op::If(if_op) => {
            let id = cx.walk.mint();
            super::emit_if_op(cx, if_op, id)
        }
        Op::And(and) => {
            let _id = cx.walk.mint();
            super::vif::emit_and(cx, and)
        }
        Op::For(for_op) => {
            let _id = cx.walk.mint();
            super::emit_for_op(cx, for_op, _id, None)
        }
        Op::OriginalFor(for_op) => Err(EmitError::original_for_provider_unavailable(for_op)),
        Op::Slot(slot) => {
            let _id = cx.walk.mint();
            cx.walk.skip(slot.bindings.len());
            super::outlet::emit_outlet(cx, slot, None, false)
        }
    }
}

fn emit_fragment<L: DomLinks>(cx: &mut EmitCx<'_, L>, root: &Region<'_>) -> Result<(), EmitError> {
    cx.use_open_block();
    cx.use_element_block();
    cx.buf.use_fragment();
    cx.buf.push("(");
    if !cx.untracked_children {
        cx.buf.push(Buf::open_block_alias());
        cx.buf.push("(), ");
    }
    let alias = cx.element_block_alias();
    cx.buf.push(alias);
    cx.buf.push("(");
    cx.buf
        .push_helper(crate::targets::dom::artifact::helper::Helper::Fragment);
    cx.buf.push(", null, [");
    cx.buf.indent();
    let mut first = true;
    // Parsing already condensed whitespace between siblings. Only the
    // leading and trailing runs are ignorable; an internal space is a
    // text VNode, matching the legacy root fragment.
    let bounds = meaningful_bounds(root);
    let mut non_comment_children = 0usize;
    let mut compound_text = false;
    let ops = root.ops.as_slice();
    let mut index = 0usize;
    while let Some(op) = ops.get(index) {
        if super::annotations::skip(cx, op) {
            index += 1;
            continue;
        }
        if let Op::Element(element) = op
            && style_carrier::is_carrier_element(element)
        {
            style_carrier::skip_carrier(cx, element);
            index += 1;
            continue;
        }
        if is_whitespace_text(op) && !is_internal_whitespace(index, bounds) {
            let _id = cx.walk.mint();
            index += 1;
            continue;
        }

        if is_fragment_text_run_op(op) {
            let start = index;
            index += 1;
            while ops.get(index).is_some_and(|candidate| {
                is_fragment_text_run_op(candidate)
                    && (!is_whitespace_text(candidate) || is_internal_whitespace(index, bounds))
            }) {
                index += 1;
            }
            let run = ops.get(start..index).unwrap_or_default();
            non_comment_children += run.len();
            // Keep the established DEV_ROOT_FRAGMENT classification even
            // though compound text is now emitted as one patchable vnode.
            compound_text |= run.iter().any(is_compound);
            if run
                .iter()
                .any(|candidate| matches!(candidate, Op::Interpolation(_)))
            {
                start_item(cx, &mut first);
                emit_create_text_vnode(cx, run)?;
            } else {
                // Preserve the shipped output for static-only root text runs.
                for candidate in run {
                    emit_units(cx, candidate, &mut first)?;
                }
            }
            continue;
        }

        if !matches!(op, Op::Comment(_)) {
            // Compound text emits several sibling values, not a single root.
            non_comment_children += 1;
            compound_text |= is_compound(op);
        }
        emit_units(cx, op, &mut first)?;
        index += 1;
    }
    cx.buf.deindent();
    cx.buf.newline();
    let mut flags = PatchFlags::STABLE_FRAGMENT;
    if non_comment_children == 1 && !compound_text {
        flags |= PatchFlags::DEV_ROOT_FRAGMENT;
    }
    cx.buf.push("]");
    super::flag::emit_patch_flag(cx, flags.bits());
    cx.buf.push("))");
    Ok(())
}

fn start_item<L: DomLinks>(cx: &mut EmitCx<'_, L>, first: &mut bool) {
    if !*first {
        cx.buf.push(",");
    }
    *first = false;
    cx.buf.newline();
}

fn emit_units<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    op: &Op<'_>,
    first: &mut bool,
) -> Result<(), EmitError> {
    match op {
        Op::Text(_) => {
            start_item(cx, first);
            emit_create_text_vnode(cx, core::slice::from_ref(op))
        }
        Op::Interpolation(interp) => emit_interp(cx, interp, first),
        Op::RenderExpr(host) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::render_expr::emit(cx, host)
        }
        Op::ChildValue(child) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::children::emit_child_value(cx, child)
        }
        Op::SlotProbeLate(child) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::render_expr::probe::late(cx, child)
        }
        Op::SlotProbeOnce(child) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::render_expr::probe::once(cx, child)
        }
        Op::RenderSlotProbeOnce(host) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::render_expr::probe::render_once(cx, host)
        }
        Op::DefaultSlotValue(host) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::render_expr::emit_retained(
                cx,
                host,
                vize_l2::op::render_expr::RetainedSlotRole::DefaultValue,
            )
        }
        Op::SlotObjectProperties(host) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::render_expr::emit_object_value(cx, host)
        }
        Op::Comment(comment) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            emit_comment_vnode(cx, comment);
            Ok(())
        }
        Op::Element(element) => {
            start_item(cx, first);
            let id = cx.walk.mint();
            cx.walk.skip(element.bindings.len());
            vnode::emit_fragment_element(cx, element, id)
        }
        Op::Component(component) => {
            start_item(cx, first);
            let id = cx.walk.mint();
            cx.walk.skip_callee(&component.callee);
            cx.walk.skip(component.bindings.len());
            super::component::emit_fragment_root(cx, component, id)
        }
        Op::If(if_op) => {
            start_item(cx, first);
            let id = cx.walk.mint();
            super::emit_if_op(cx, if_op, id)
        }
        Op::And(and) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::vif::emit_and(cx, and)
        }
        Op::For(for_op) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            super::emit_for_op(cx, for_op, _id, None)
        }
        Op::OriginalFor(for_op) => Err(EmitError::original_for_provider_unavailable(for_op)),
        Op::Slot(slot) => {
            start_item(cx, first);
            let _id = cx.walk.mint();
            cx.walk.skip(slot.bindings.len());
            super::outlet::emit_outlet(cx, slot, None, false)
        }
    }
}

fn emit_interp<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    interp: &InterpolationOp<'_>,
    first: &mut bool,
) -> Result<(), EmitError> {
    let id = cx.walk.mint();
    match interp.expression {
        ExprRef::Js(_) => {
            start_item(cx, first);
            emit_interpolation(cx, interp, id)
        }
        ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::Compound => {
            let id = id.ok_or(EmitError::unsupported_at(
                Reason::WalkIdOverflow,
                interp.span,
            ))?;
            let parts = cx
                .texts
                .get(id)
                .ok_or(EmitError::unsupported_at_node(
                    Reason::MissingTextFacts,
                    interp.span,
                    id,
                ))?
                .parts
                .clone();
            for part in &parts {
                start_item(cx, first);
                if part.dynamic {
                    emit_dynamic_part(
                        cx,
                        part.text.as_str(),
                        L::at(|| part.span),
                        part.raw_html,
                        Site::Expression,
                    )?;
                } else {
                    emit_plain_text_vnode(cx, part.text.as_str(), L::at(|| part.span));
                }
            }
            Ok(())
        }
        ExprRef::Opaque(opaque) if is_empty_interpolation(opaque) => {
            start_item(cx, first);
            emit_to_display_string(cx, "", L::unauthored());
            Ok(())
        }
        _ => {
            start_item(cx, first);
            emit_raw_interpolation_or_refuse(cx, interp.expression)
        }
    }
}

fn meaningful_bounds(root: &Region<'_>) -> Option<(usize, usize)> {
    let mut first = None;
    let mut last = None;
    for (index, op) in root.ops.iter().enumerate() {
        if style_carrier::is_carrier(op)
            || is_whitespace_text(op)
            || super::annotations::is_annotation(op)
        {
            continue;
        }
        if first.is_none() {
            first = Some(index);
        }
        last = Some(index);
    }
    first.zip(last)
}

fn is_internal_whitespace(index: usize, bounds: Option<(usize, usize)>) -> bool {
    bounds.is_some_and(|(start, end)| index > start && index < end)
}

fn is_compound(op: &Op<'_>) -> bool {
    matches!(
        op,
        Op::Interpolation(interp)
            if matches!(
                interp.expression,
                ExprRef::Opaque(opaque) if opaque.reason == OpaqueReason::Compound
            )
    )
}

fn is_fragment_text_run_op(op: &Op<'_>) -> bool {
    matches!(op, Op::Text(_) | Op::Interpolation(_))
}
