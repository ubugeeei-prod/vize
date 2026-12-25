//! Property helpers shared by the v-for item generation paths.

use crate::{ElementNode, ElementType, PropNode, TemplateChildNode};

use super::{generate::generate_single_prop, helpers::should_skip_prop};
use crate::codegen::{
    context::CodegenContext,
    element::helpers::is_is_prop,
    props::{
        StaticMerge, duplicate_von_event_keys, generate_merged_event_handlers, get_von_event_key,
    },
};
use vize_shared_lib::{FxHashSet, String};

pub(super) enum EventPropAction {
    Single,
    Merged(String),
    Skip,
}

pub(super) fn event_prop_sets(
    ctx: &CodegenContext,
    props: &[PropNode<'_>],
) -> (FxHashSet<String>, FxHashSet<String>) {
    let duplicate_events = if ctx.merge_props {
        duplicate_von_event_keys(props, ctx.props_is_plain_element)
    } else {
        FxHashSet::default()
    };
    (duplicate_events, FxHashSet::default())
}

pub(super) fn event_prop_action(
    ctx: &CodegenContext,
    prop: &PropNode<'_>,
    duplicate_events: &FxHashSet<String>,
    emitted_events: &mut FxHashSet<String>,
) -> EventPropAction {
    let PropNode::Directive(dir) = prop else {
        return EventPropAction::Single;
    };
    let Some(key) = get_von_event_key(dir, ctx.props_is_plain_element) else {
        return EventPropAction::Single;
    };
    if !duplicate_events.contains(&key) {
        return EventPropAction::Single;
    }
    if emitted_events.insert(key.clone()) {
        EventPropAction::Merged(key)
    } else {
        EventPropAction::Skip
    }
}

pub(super) fn generate_event_prop_action(
    ctx: &mut CodegenContext,
    action: EventPropAction,
    prop: &PropNode<'_>,
    props: &[PropNode<'_>],
    static_merge: StaticMerge<'_>,
) {
    match action {
        EventPropAction::Single => generate_single_prop(ctx, prop, static_merge),
        EventPropAction::Merged(key) => generate_merged_event_handlers(ctx, props, &key),
        EventPropAction::Skip => {}
    }
}

pub(super) fn strip_need_patch_for_v_for_item(patch_flag: Option<i32>) -> Option<i32> {
    patch_flag.and_then(|flag| {
        let next = flag & !512;
        (next > 0).then_some(next)
    })
}

pub(super) fn is_for_item_segment_skip_prop(prop: &PropNode<'_>, skip_is_prop: bool) -> bool {
    if should_skip_prop(prop) || (skip_is_prop && is_is_prop(prop)) {
        return true;
    }
    matches!(
        prop,
        PropNode::Directive(dir)
            if dir.arg.is_none() && (dir.name == "bind" || dir.name == "on")
    )
}

/// A bare `<template v-for>` around one key-less component renders it directly.
pub(super) fn unwrap_template_sole_component<'a>(el: &'a ElementNode<'a>) -> &'a ElementNode<'a> {
    crate::steps::v_for::template_item_component(el).unwrap_or(el)
}

pub(super) fn unwrap_template_single_element<'a>(
    ctx: &CodegenContext,
    el: &'a ElementNode<'a>,
) -> Option<&'a ElementNode<'a>> {
    if el.tag_type != ElementType::Template {
        return None;
    }
    let [TemplateChildNode::Element(child_el)] = el.children.as_slice() else {
        return None;
    };
    (!ctx.is_authored_call(child_el) && child_el.tag_type == ElementType::Element)
        .then_some(child_el)
}

pub(super) fn push_null_props_if_missing(ctx: &mut CodegenContext, emitted_props: bool) {
    if !emitted_props {
        ctx.push(", null");
    }
}

/// Whether a stable `v-for` item root must stay a block, as Vue's
/// `isBlockRequired`: a custom directive, or a `@vue:before-update` hook, on
/// an element with children runs `beforeUpdate` before its children patch
/// only when the element owns their block.
pub(super) fn item_requires_block(el: &ElementNode<'_>) -> bool {
    if el.children.is_empty() {
        return false;
    }
    el.props.iter().any(|prop| {
        let PropNode::Directive(dir) = prop else {
            return false;
        };
        match dir.name {
            "on" => matches!(
                &dir.arg,
                Some(crate::ExpressionNode::Simple(arg))
                    if arg.is_static
                        && matches!(arg.content, "vue:before-update" | "vue:beforeUpdate")
            ),
            _ => false,
        }
    }) || crate::codegen::element::has_custom_directives(el)
}
