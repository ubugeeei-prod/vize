mod scans;

use crate::targets::dom::artifact::buf::DomLinks;
use alloc::vec::Vec as StdVec;

use vize_l0::id::NodeId;
use vize_l2::op::{Attribute, BindingOp, ComponentOp, DynamicName, Op, Region};

use super::super::EmitCx;
use super::super::hoist::compact_props_object;
use super::super::props_static::ComponentHoistProps;
use super::super::{EmitError, directive, props_static, slots};
use super::selector::PropFilter;
use scans::has_nested_for_component_static_bind_props;

pub(super) fn has_rendered_binds(component: &ComponentOp<'_>, selector: PropFilter<'_>) -> bool {
    component.bindings.iter().any(|binding| {
        !(matches!(binding, BindingOp::SlotContent(_))
            || slots::is_slots_spread(binding)
            || directive::is_runtime(binding)
            || super::super::memo::is_memo(binding)
            || super::super::once::is_once(binding)
            || matches!(binding, BindingOp::VueCloak(_))
            || selector.excludes_binding(binding))
    })
}

pub(super) fn has_rendered_attrs(component: &ComponentOp<'_>, selector: PropFilter<'_>) -> bool {
    component
        .attributes
        .iter()
        .any(|attr| !selector.excludes_attribute(attr))
}

pub(super) fn has_component_root_slot(bindings: &[BindingOp<'_>]) -> bool {
    bindings
        .iter()
        .any(|binding| matches!(binding, BindingOp::SlotContent(_)))
}

pub(super) fn rendered_hoist_attrs<'a, 'b>(
    component: &'b ComponentOp<'a>,
    selector: PropFilter<'_>,
) -> StdVec<&'b Attribute<'a>> {
    component
        .attributes
        .iter()
        .filter(|attr| !selector.excludes_attribute(attr))
        .collect()
}

pub(super) fn hoistable_static_props(
    component: &ComponentOp<'_>,
    selector: PropFilter<'_>,
    hoist_attrs: &[&Attribute<'_>],
    is_ts: bool,
    scope_id: Option<&str>,
) -> Result<Option<ComponentHoistProps>, EmitError> {
    if selector.selected() {
        if has_rendered_binds(component, selector) {
            return Ok(None);
        }
        return Ok((!hoist_attrs.is_empty()).then(|| ComponentHoistProps {
            source: compact_props_object(hoist_attrs.iter().copied(), scope_id),
            dynamic_values: false,
            non_key: hoist_attrs.iter().any(|attr| attr.name != "key"),
            valued_prop: hoist_attrs.iter().any(|attr| attr.value.is_some()),
            all_static_binds: false,
        }));
    }
    props_static::component_hoist_props(&component.attributes, &component.bindings, is_ts, scope_id)
}

pub(super) fn can_hoist_static_props<L: DomLinks>(
    cx: &EmitCx<'_, L>,
    component: &ComponentOp<'_>,
    id: Option<NodeId>,
    position: props_static::PropHoistPosition,
    has_slots: bool,
    creates_slots: bool,
    props: Option<&ComponentHoistProps>,
) -> Result<bool, EmitError> {
    let Some(props) = props else {
        return Ok(false);
    };
    // The once cache owns this vnode's props. The shipped hoist walk only
    // visits its children, so do not introduce a separate props hoist here.
    if cx.conditional_v_for_item || super::super::once::has(&component.bindings) {
        return Ok(false);
    }
    let text_only_default = slots::has_text_only_implicit_default(&component.children);
    let has_runtime_directive = directive::has_runtime(&component.bindings);
    let nested_slot_key = cx.slot_param_depth > 0
        && (has_slots || creates_slots)
        && has_nested_component_key(&component.children);
    let nested_for_static_bind_props = (cx.in_v_for || cx.slot_param_depth > 0)
        && (has_slots || creates_slots)
        && has_nested_for_component_static_bind_props(&component.children, cx.is_ts)?;
    let forwarded_slot_only =
        has_slots && children_are_forwarded_slot_outlets_only(&component.children);
    let direct_static_slot_vnodes =
        has_slots && children_are_direct_static_vnode_hoists(&component.children, cx.is_ts);
    let mixed_static_slot_vnode =
        has_slots && children_are_mixed_text_and_static_vnode_hoists(&component.children, cx.is_ts);
    let dynamic_forwarded_slot_hoist = props.dynamic_values
        && forwarded_slot_only
        && !has_runtime_directive
        && !cx.in_v_for
        && cx.slot_param_depth == 0;
    let dynamic_direct_static_slot_hoist = props.dynamic_values
        && direct_static_slot_vnodes
        && !has_runtime_directive
        && !cx.in_v_for
        && cx.slot_param_depth == 0;
    let dynamic_mixed_static_slot_hoist = props.dynamic_values
        && mixed_static_slot_vnode
        && !has_runtime_directive
        && !cx.in_v_for
        && cx.slot_param_depth == 0;
    let loop_or_scoped_slot_hoist = (cx.in_v_for || cx.slot_param_depth > 0)
        && (text_only_default
            || (props.all_static_binds
                && !has_runtime_directive
                && !nested_slot_key
                && !nested_for_static_bind_props));
    let hoist_context = (cx.hoist_static_vnodes && text_only_default) || loop_or_scoped_slot_hoist;
    let is_template_for_root = id.is_some_and(|id| cx.template_for_item_root_id == Some(id));
    let dynamic_props_hoistable = !props.dynamic_values
        || !has_slots
        || text_only_default
        || dynamic_forwarded_slot_hoist
        || dynamic_direct_static_slot_hoist
        || dynamic_mixed_static_slot_hoist;
    let transition_direct_slot_outlet = matches!(
        crate::targets::dom::artifact::builtin::legacy_asset_name(component),
        Some("Transition" | "transition")
    ) && has_slots
        && has_direct_slot_outlet(&component.children);
    let transition_props_slot_hoist = transition_props_slot_hoist(component, has_slots);
    Ok((!transition_direct_slot_outlet
        && !is_template_for_root
        && dynamic_props_hoistable
        && props_static::should_hoist(cx, id, position))
        || (is_template_for_root
            && dynamic_props_hoistable
            && id.is_some_and(|id| {
                cx.template_for_item_root_id == Some(id)
                    && props_static::props_hoistable(cx, Some(id))
                    && !has_runtime_directive
            }))
        || (!props.dynamic_values
            && props.valued_prop
            && !props.all_static_binds
            && !has_runtime_directive
            && (hoist_context || transition_props_slot_hoist))
        || (props.dynamic_values
            && !transition_direct_slot_outlet
            && cx.slot_param_depth == 0
            && !cx.in_v_for
            && dynamic_props_hoistable)
        || (!props.all_static_binds
            && direct_static_slot_vnodes
            && !has_runtime_directive
            && cx.slot_param_depth == 0
            && !cx.in_v_for))
}

fn has_nested_component_key(region: &Region<'_>) -> bool {
    region.ops.iter().any(|op| match op {
        Op::Element(element) => has_nested_component_key(&element.children),
        Op::Component(component) => {
            has_component_key(component) || has_nested_component_key(&component.children)
        }
        Op::If(if_op) => if_op
            .branches
            .iter()
            .any(|branch| has_nested_component_key(&branch.region)),
        Op::And(and) => has_nested_component_key(&and.region),
        Op::For(for_op) => for_op.regions().any(has_nested_component_key),
        Op::OriginalFor(for_op) => has_nested_component_key(&for_op.region),
        Op::Slot(slot) => has_nested_component_key(&slot.fallback),
        Op::RenderExpr(_)
        | Op::RenderSlotProbeOnce(_)
        | Op::DefaultSlotValue(_)
        | Op::SlotObjectProperties(_) => false,
        Op::Text(_)
        | Op::Interpolation(_)
        | Op::ChildValue(_)
        | Op::SlotProbeLate(_)
        | Op::SlotProbeOnce(_)
        | Op::Comment(_) => false,
    })
}

fn children_are_forwarded_slot_outlets_only(region: &Region<'_>) -> bool {
    let mut found = false;
    for op in region.ops.iter() {
        if slots::is_whitespace_text(op) {
            continue;
        }
        match op {
            Op::Slot(_) => found = true,
            _ => return false,
        }
    }
    found
}

pub(super) fn children_are_direct_static_vnode_hoists(region: &Region<'_>, is_ts: bool) -> bool {
    let mut found = false;
    for op in region.ops.iter() {
        if slots::is_whitespace_text(op) {
            continue;
        }
        match op {
            Op::Element(element) if super::super::hoist::is_hoistable(element, is_ts) => {
                found = true
            }
            _ => return false,
        }
    }
    found
}

fn children_are_mixed_text_and_static_vnode_hoists(region: &Region<'_>, is_ts: bool) -> bool {
    let mut found = false;
    for op in region.ops.iter() {
        if slots::is_whitespace_text(op) {
            continue;
        }
        match op {
            Op::Text(_) => {}
            Op::Element(element) if super::super::hoist::is_hoistable(element, is_ts) => {
                found = true
            }
            _ => return false,
        }
    }
    found
}

fn has_component_key(component: &ComponentOp<'_>) -> bool {
    component.attributes.iter().any(|attr| attr.name == "key")
        || component.bindings.iter().any(|binding| {
            matches!(
                binding,
                BindingOp::Bind(bind) if matches!(bind.name, Some(DynamicName::Static("key")))
            )
        })
}

pub(super) fn transition_props_slot_hoist(component: &ComponentOp<'_>, has_slots: bool) -> bool {
    matches!(
        crate::targets::dom::artifact::builtin::legacy_asset_name(component),
        Some("Transition" | "transition")
    ) && has_slots
        && (children_are_bare_forwarded_slot_outlets_only(&component.children)
            || (!has_direct_slot_outlet(&component.children)
                && has_element_with_direct_slot_outlet(&component.children)))
}

fn children_are_bare_forwarded_slot_outlets_only(region: &Region<'_>) -> bool {
    let mut found = false;
    for op in region.ops.iter() {
        if slots::is_whitespace_text(op) {
            continue;
        }
        match op {
            Op::Slot(slot) if slot.attributes.is_empty() && slot.bindings.is_empty() => {
                found = true;
            }
            _ => return false,
        }
    }
    found
}

fn has_direct_slot_outlet(region: &Region<'_>) -> bool {
    region.ops.iter().any(|op| matches!(op, Op::Slot(_)))
}

fn has_element_with_direct_slot_outlet(region: &Region<'_>) -> bool {
    region
        .ops
        .iter()
        .any(|op| matches!(op, Op::Element(element) if element.bindings.is_empty() && has_direct_slot_outlet(&element.children)))
}
