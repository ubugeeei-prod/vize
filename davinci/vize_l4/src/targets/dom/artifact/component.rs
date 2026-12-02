//! Component emission, including slots, builtins, and dynamic components.

pub(super) mod binding;
mod call_props;
mod checks;
mod children_arg;
mod data;
mod entry;
mod preamble;
pub(super) mod selector;

use crate::targets::dom::artifact::buf::DomLinks;
use call_props::{has_rendered_attrs, has_rendered_binds, rendered_hoist_attrs};
use checks::admit;

use vize_l0::id::NodeId;
use vize_l2::op::{ComponentCallee, ComponentOp};

use super::EmitCx;
use super::EmitError;
use super::UnsupportedReason as Reason;
use super::builtin;
use super::children::children_need_text_flag;
use super::create_slots;
use super::directive;
use super::flag::emit_patch_flag;
use super::helper::Helper;
use super::patch::{
    apply_static_ref_patch_filtered, prune_legacy_patchless_dynamic_props_filtered,
};
use super::props::{BindPropsOptions, emit_bind_props};
use super::props_dynamic::emit_dynamic_props;
use super::props_static;
use super::props_static::PropHoistPosition as Position;
use super::slots;
use vize_l2::op::vue::asset_identifier;

pub(super) use entry::{
    emit_for_item, emit_fragment_root, emit_if_branch, emit_nested, emit_once, emit_root,
};
pub(super) use preamble::{emit_resolves, emit_resolves_linked, note as note_name};

pub(super) fn emit_call<L: DomLinks>(
    cx: &mut EmitCx<'_, L>,
    component: &ComponentOp<'_>,
    block: bool,
    if_key: Option<&str>,
    for_item: bool,
    id: Option<NodeId>,
    position: Position,
) -> Result<(), EmitError> {
    let selector = selector::PropFilter::component(component)?;
    admit(cx, component, selector)?;
    let slot_if_branch_root = core::mem::take(&mut cx.slot_if_branch_root);
    if matches!(position, Position::Root) && cx.hoist_static && cx.scope.inline() {
        super::props_object::check_hoist_gap(&component.attributes, &component.bindings)?;
    }
    let create = create_slots::needs_create_slots(cx, &component.children);
    let spread = slots::slots_spread(&component.bindings)?;
    // `has_slot_children`: the shipped codegen builds no slot object for a
    // component without children unless `v-slots` forwards one — even when
    // the component's own `v-slot` names a slot (P3-17, measured on the
    // production-path parity oracle).
    let facts = id
        .and_then(|id| cx.facts.slot_facts.get(id))
        .filter(|_| !component.children.ops.is_empty() || spread.is_some());
    // Existing SlotContent/template carriers retain their established slot ABI.
    // They are an explicit compatibility realization, not retained slot values.
    let array = builtin::array_children(component)
        && (component.callee.children_policy().is_none() || data::applies(cx, component, id));
    if array && component.callee.children_policy().is_none() && (create || spread.is_some()) {
        return Err(EmitError::unsupported_at(
            Reason::ArrayBuiltinCannotUseSlotObject,
            component.span,
        ));
    }
    let direct_children = component.callee.children_policy().is_some()
        && (!component.children.ops.is_empty() || spread.is_some());
    let has_array = array && (direct_children || slots::has_implicit_default(&component.children));
    let has_slots = !array && (direct_children || facts.is_some() || create || spread.is_some());
    let captures_scope = has_slots && slots::references_current_scope(cx, &component.children);
    let forwards_slot = super::outlet::has_forwarded_outlet(&component.children);
    let filler_default_props_placeholder =
        !array && !has_slots && slots::filler_default_needs_props_placeholder(&component.children);
    let dynamic_names = create || facts.is_some_and(slots::has_dynamic_names) || spread.is_some();
    let transition_slot_root = builtin::transition_slot_root(component);
    let transition_props_slot_hoist = call_props::transition_props_slot_hoist(component, has_slots);
    let helper = if block {
        cx.component_block_helper()
    } else {
        Helper::CreateVNode
    };
    if matches!(
        &component.callee,
        ComponentCallee::ResolvedAssetSlots(_)
            | ComponentCallee::ResolvedAssetArray(_)
            | ComponentCallee::RuntimeValue(_, _)
    ) {
        // These current-data roles own a node range, not a lexical tag ExprRef.
        cx.buf.anchor(component.span.start);
    }
    cx.buf.push_helper(helper);
    cx.buf.push("(");
    match &component.callee {
        ComponentCallee::Asset(name) => {
            if let Some(helper) = builtin::helper(name) {
                cx.buf.use_helper(helper);
                cx.buf.push(helper.alias());
            } else if !binding::push_tag_anchored(cx, name) {
                cx.buf.push(asset_identifier("component", name).as_str());
            }
        }
        ComponentCallee::DirectValue(value, _) => {
            builtin::emit_direct_tag(cx, value)?;
        }
        ComponentCallee::FrameworkSelection(_) => {
            builtin::emit_dynamic_tag(cx, component, selector)?;
        }
        ComponentCallee::ResolvedAssetSlots(name) | ComponentCallee::ResolvedAssetArray(name) => {
            builtin::emit_resolved_tag(cx, name)
        }
        ComponentCallee::RuntimeValue(value, _) => builtin::emit_runtime_tag(cx, *value),
    }
    let has_binds = has_rendered_binds(component, selector);
    let has_attrs = has_rendered_attrs(component, selector);
    let has_custom = directive::has_custom(&component.bindings);
    let has_runtime = directive::has_runtime(&component.bindings);
    let has_component_root_slot = call_props::has_component_root_slot(&component.bindings);
    let hoist_attrs = rendered_hoist_attrs(component, selector);
    let static_nested = builtin::has_static_nested(&component.children);
    let builtin_helper = builtin::legacy_asset_name(component)
        .and_then(builtin::helper)
        .is_some();
    let hoistable_static_props = if !cx.hoist_static || cx.hoisted_scope_id.is_some() {
        None
    } else {
        call_props::hoistable_static_props(
            component,
            selector,
            &hoist_attrs,
            cx.is_ts,
            cx.scope_id,
        )?
    };
    // A key injected from `<template v-for>` (the component has no key of its
    // own) makes the item props dynamic, so the shipped lane registers no
    // item-root hoist for them.
    let injected_template_key =
        if_key.is_some() && !super::vfor::has_dynamic_item_key(&component.bindings);
    if for_item
        && !injected_template_key
        && !has_component_root_slot
        && !has_custom
        && !has_runtime
        && cx.slot_param_depth == 0
        && let Some(props) = hoistable_static_props.as_ref()
        && props.non_key
        && (props_static::should_hoist(cx, id, props_static::PropHoistPosition::ForItem)
            || (props.dynamic_values && !has_slots && !has_array))
    {
        cx.buf.push_hoist(props.source.clone());
    }
    let static_props_hoist_blocked = has_custom
        || for_item
        || if_key.is_some()
        || has_component_root_slot
        || slot_if_branch_root;
    let can_hoist_static_props = !static_props_hoist_blocked
        && call_props::can_hoist_static_props(
            cx,
            component,
            id,
            position,
            has_slots,
            create,
            hoistable_static_props.as_ref(),
        )?;
    let foreign_static_props = id
        .and_then(|id| cx.facts.static_facts.get(id))
        .is_some_and(|fact| fact.foreign && fact.props_hoistable);
    let inline_root_hoist = props_static::inline_root_hoist(cx, id, position);
    // `can_hoist_static_props` holds only for a hoistable props object.
    let hoistable = hoistable_static_props
        .as_ref()
        .filter(|_| can_hoist_static_props);
    let hoisted_static_props = if let Some(props) = hoistable
        && (inline_root_hoist
            || (!array
                && (facts.is_some() || create || foreign_static_props)
                && (!builtin_helper
                    || static_nested
                    || call_props::children_are_direct_static_vnode_hoists(
                        &component.children,
                        cx.is_ts,
                    )
                    || transition_props_slot_hoist
                    || foreign_static_props))
            || (array && static_nested))
    {
        Some(cx.buf.push_hoist(props.source.clone()))
    } else {
        None
    };
    if hoisted_static_props.is_none()
        && static_nested
        && let Some(props) = hoistable
    {
        cx.buf.push_hoist(props.source.clone());
    }
    let mut patch =
        cx.materialize_component_patch_facts(id, &component.bindings, selector, if_key, for_item);
    if has_slots {
        prune_legacy_patchless_dynamic_props_filtered(
            &component.bindings,
            &mut patch.dynamic_props,
            selector,
        );
        if patch.dynamic_props.is_empty() {
            patch.flag &= !8;
        }
    }
    let mut flag = patch.flag;
    if array && children_need_text_flag(cx, &component.children) {
        flag |= 1;
    }
    if (cx.untracked_children && has_slots)
        || (cx.in_v_for && has_slots)
        || dynamic_names
        || captures_scope
        || builtin::always_dynamic_slots(component)
        || (cx.slot_param_depth > 0 && forwards_slot)
    {
        flag |= 1024;
    }
    apply_static_ref_patch_filtered(&component.attributes, &mut flag, selector);
    if for_item {
        flag &= !512;
    }
    if cx.lazy_render_children {
        // A host callback can mutate props outside the authored binding list.
        flag = 0;
        patch.dynamic_props.clear();
    }
    let emit_flag = flag != 0;
    if let Some(alias) = hoisted_static_props.as_ref() {
        cx.buf.push(", ");
        cx.buf.push(alias.as_str());
    } else if if_key.is_some() || has_binds || has_attrs {
        cx.buf.push(", ");
        emit_bind_props(
            cx,
            &component.attributes,
            &component.bindings,
            BindPropsOptions {
                if_key,
                selector,
                for_item,
                is_plain_element: false,
                force_multiline: for_item && if_key.is_some() && has_component_root_slot,
            },
        )?;
    } else if for_item && directive::has_custom(&component.bindings) {
        cx.buf.push(", { }");
    } else if emit_flag || has_slots || has_array || filler_default_props_placeholder {
        cx.buf.push(", null");
    }
    let previous_template_if_branch_root = cx.template_if_branch_root;
    if previous_template_if_branch_root {
        cx.template_if_branch_root = false;
    }
    let children_result = children_arg::emit(
        cx,
        component,
        children_arg::Args {
            array,
            has_array,
            create,
            facts,
            spread: spread.as_ref(),
            emit_flag,
            // A `v-for` item's key is not a branch key: the shipped codegen
            // keeps the builtin's array children multi-line there (P3-17).
            keyed_branch: if_key.is_some() && !for_item,
            transition_slot_root,
            captures_scope,
        },
    );
    cx.template_if_branch_root = previous_template_if_branch_root;
    children_result?;
    if emit_flag {
        emit_patch_flag(cx, flag);
    }
    emit_dynamic_props(cx, &patch.dynamic_props);
    cx.buf.push(")");
    Ok(())
}
