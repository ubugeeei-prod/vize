//! Unwrapped `<template v-if>` / `<template v-for>` fragments.
//!
//! The lowering unwraps the wrapper, so emit reads
//! [`BranchFragments::fragment`] / [`LoopFragment`] to recover the
//! shipped codegen split: a single element unwraps to a block (including
//! static nodes, because a `v-for` item must keep block tracking); text /
//! multi child stays a `STABLE_FRAGMENT`.

mod fragment;

use crate::targets::dom::artifact::buf::DomLinks;
use vize_l0::String;
use vize_l2::op::{IfBranch, Op};

pub(super) use fragment::emit_inline;
use fragment::{ChildMode, emit_inner_fragment};

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::js::escape_js_string;
use super::prefix::Site;
use vize_l2::analysis::fragment_facts::{FragmentAttr, FragmentClass, FragmentKey};

pub(super) fn wrapper_key_js<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    key: &FragmentKey,
) -> Result<String, EmitError> {
    match key {
        FragmentKey::Static { value: None, .. } => Ok(String::from("\"\"")),
        FragmentKey::Static {
            value: Some(value), ..
        } => {
            let mut out = String::from("\"");
            out.push_str(escape_js_string(value.as_str()).as_str());
            out.push('"');
            Ok(out)
        }
        FragmentKey::Dynamic { source, span } if source.is_empty() => Err(
            EmitError::unsupported_at(Reason::TemplateDynamicKeyEmpty, *span),
        ),
        FragmentKey::Dynamic { source, .. } if cx.prefixing() => {
            cx.prefixed_text(source.as_str(), Site::Expression)
        }
        FragmentKey::Dynamic { source, .. } => Ok(source.clone()),
    }
}

pub(super) fn emit_if_template_branch<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    branch: &IfBranch<'_>,
    key: &str,
) -> Result<(), EmitError> {
    if should_unwrap_if(&branch.region.ops) {
        return unwrap_if(cx, branch, key);
    }
    emit_inner_fragment(
        cx,
        &branch.region.ops,
        Some(key),
        &[],
        None,
        ChildMode::ForceArray,
        L::at(|| branch.span),
    )
}

/// A non-template branch region without a single root: one keyed
/// `STABLE_FRAGMENT` over its ops.
pub(super) fn emit_branch_fragment<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
    key: &str,
    span: L::At,
) -> Result<(), EmitError> {
    emit_inner_fragment(cx, ops, Some(key), &[], None, ChildMode::ForceArray, span)
}

/// A single child is the branch block itself, static or not: a branch has to
/// be a block, so Vue never hoists it out from under the branch key.
fn should_unwrap_if(ops: &[Op<'_>]) -> bool {
    matches!(
        ops,
        [Op::Element(_)] | [Op::Component(_)] | [Op::Slot(_)] | [Op::For(_)] | [Op::OriginalFor(_)]
    )
}

/// `v-once` on the single child caches that child only: the condition stays
/// live and the cached block is reused whenever the branch renders again.
fn unwrap_if<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    branch: &IfBranch<'_>,
    key: &str,
) -> Result<(), EmitError> {
    let once = match branch.region.ops.as_slice() {
        [Op::Element(element)] => super::once::has(&element.bindings),
        [Op::Component(component)] => super::once::has(&component.bindings),
        _ => false,
    };
    if once {
        return super::once::emit_cached(cx, |cx| emit_unwrapped_if(cx, branch, key));
    }
    emit_unwrapped_if(cx, branch, key)
}

fn emit_unwrapped_if<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    branch: &IfBranch<'_>,
    key: &str,
) -> Result<(), EmitError> {
    match branch.region.ops.as_slice() {
        [Op::Element(element)] => {
            let id = cx.walk.mint();
            cx.walk.skip(element.bindings.len());
            let previous = cx.template_if_branch_root;
            cx.template_if_branch_root = true;
            let result = super::emit_if_branch_call(cx, element, key, id);
            cx.template_if_branch_root = previous;
            result
        }
        [Op::Component(component)] => {
            let id = cx.walk.mint();
            cx.walk.skip_callee(&component.callee);
            cx.walk.skip(component.bindings.len());
            let previous = cx.template_if_branch_root;
            cx.template_if_branch_root = true;
            let result = super::component::emit_if_branch(cx, component, key, id);
            cx.template_if_branch_root = previous;
            result
        }
        [Op::Slot(slot)] => {
            let _id = cx.walk.mint();
            cx.walk.skip(slot.bindings.len());
            super::outlet::emit_outlet(cx, slot, Some(key), true)
        }
        [Op::For(for_op)] => {
            let id = cx.walk.mint();
            let previous = cx.template_if_for_branch_root;
            cx.template_if_for_branch_root = true;
            let result = super::emit_for_op(cx, for_op, id, Some(key));
            cx.template_if_for_branch_root = previous;
            result
        }
        [Op::OriginalFor(for_op)] => Err(EmitError::original_for_provider_unavailable(for_op)),
        _ => Err(EmitError::unsupported_at(
            Reason::TemplateUnwrapShape,
            branch.span,
        )),
    }
}

pub(super) fn should_unwrap_for(ops: &[Op<'_>]) -> bool {
    matches!(ops, [Op::Element(element)] if !super::slots::is_slot_template(element))
}

pub(super) fn emit_for_template_item<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    ops: &[Op<'_>],
    stable: bool,
    key: Option<&str>,
    attributes: &[FragmentAttr],
    class: Option<&FragmentClass>,
) -> Result<(), EmitError> {
    if should_unwrap_for(ops) {
        let element = match ops.first() {
            Some(Op::Element(element)) => element,
            Some(op) => return Err(EmitError::unsupported_op(Reason::TemplateUnwrapShape, op)),
            None => return Err(EmitError::unsupported(Reason::TemplateUnwrapShape)),
        };
        let id = cx.walk.mint();
        cx.walk.skip(element.bindings.len());
        let previous = cx.suppress_template_for_child_key;
        cx.suppress_template_for_child_key = true;
        let result = super::emit_for_item_call(cx, element, id, stable, key);
        cx.suppress_template_for_child_key = previous;
        return result;
    }
    // A sole key-less component is the loop item's vnode, as in Vue's
    // transformFor. Wrapper attributes or an authored child key keep the
    // fragment carrier. Nothing is suppressed: the component has no key of
    // its own, and its directives and slot contents emit normally.
    if let [Op::Component(component)] = ops
        && attributes.is_empty()
        && class.is_none()
        && !super::vfor::has_dynamic_item_key(&component.bindings)
    {
        let id = cx.walk.mint();
        cx.walk.skip_callee(&component.callee);
        cx.walk.skip(component.bindings.len());
        return super::component::emit_for_item(cx, component, id, key);
    }
    if matches!(ops, [Op::Component(_)]) {
        let previous = cx.template_for_item_single_root;
        cx.template_for_item_single_root = true;
        let result = emit_inner_fragment(
            cx,
            ops,
            key,
            attributes,
            class,
            ChildMode::GenerateNode,
            L::unauthored(),
        );
        cx.template_for_item_single_root = previous;
        return result;
    }
    emit_inner_fragment(
        cx,
        ops,
        key,
        attributes,
        class,
        ChildMode::ForceArray,
        L::unauthored(),
    )
}
