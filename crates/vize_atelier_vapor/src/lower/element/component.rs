//! Component, slot outlet, dynamic component, and v-model lowering.

use super::{
    BlockIRNode, Box, ComponentKind, CreateComponentIRNode, ElementNode, ExpressionNode, IRProp,
    IRSlot, OperationNode, PropNode, SimpleExpressionNode, SourceLocation, String,
    TransformContext, Vec, transform_children,
};
use crate::ir::{SlotLayout, finish_slot};

mod implicit_slot;
mod model;
mod prop_key;
mod slots;
mod structural_slots;
use super::template::{is_runtime_only_attr, transform_template_ref};
use model::transform_component_v_model;
use prop_key::modified_prop_key;

/// Transform a component element into a `CreateComponent` operation.
///
/// This handles slot collection, built-in component kinds, dynamic components,
/// parent anchors, and `v-show` metadata in one pass so ID allocation remains
/// deterministic.
pub(super) fn transform_component<'a>(
    ctx: &mut TransformContext<'a>,
    el: &ElementNode<'a>,
    block: &mut BlockIRNode<'a>,
    existing_id: Option<usize>,
    parent: Option<usize>,
    anchor: Option<crate::ir::InsertionAnchor>,
    add_return: bool,
) {
    let tag = el.tag;
    let kind = match tag {
        _ if super::uses_plain_element(el) => ComponentKind::PlainElement(el.ns),
        _ if let Some(kind) = ComponentKind::builtin(tag) => kind,
        "Component" if el.props.iter().any(|prop| match prop {
            PropNode::Attribute(attr) => attr.name == "is",
            PropNode::Directive(dir) => {
                dir.name == "bind"
                    && matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == "is")
            }
        }) =>
        {
            ComponentKind::Dynamic
        }
        "component"
            if vize_l0::general::is_authored_tag(ctx.source, el.loc.span, tag)
                || el.props.iter().any(|prop| {
                    matches!(prop, PropNode::Directive(dir)
                        if dir.name == "bind"
                            && matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == "is")
                            && dir.loc.span.start == el.loc.span.start.saturating_add(1))
                }) =>
        {
            ComponentKind::Dynamic
        }
        _ => ComponentKind::Regular,
    };

    let mut props = Vec::with_capacity_in(el.props.len(), &ctx.allocator);
    let mut slots = Vec::new_in(&ctx.allocator);
    let mut v_show_exp: Option<Box<'a, SimpleExpressionNode<'a>>> = None;
    let mut is_expr: Option<Box<'a, SimpleExpressionNode<'a>>> = None;
    let mut is_selected = false;
    let mut has_dynamic_slot = false;
    let mut has_template_ref = false;

    // Check for v-slot on the component itself (named or default slot)
    let mut has_v_slot_on_component = false;
    let mut slot_props_expr: Option<String> = None;
    let mut own_slot_name = SimpleExpressionNode::new("default", true, SourceLocation::STUB);
    for prop in el.props.iter() {
        if let PropNode::Directive(dir) = prop
            && dir.name == "slot"
        {
            has_v_slot_on_component = true;
            let (name, is_static) = slots::resolve_named_slot(dir);
            own_slot_name = SimpleExpressionNode::new(
                ctx.allocator.alloc_str(&name),
                is_static,
                dir.arg
                    .as_ref()
                    .map_or(SourceLocation::STUB, |arg| arg.loc().clone()),
            );
            has_dynamic_slot |= !is_static;
            if let Some(ref exp) = dir.exp
                && let ExpressionNode::Simple(s) = exp
            {
                slot_props_expr = Some(s.content.into());
            }
        }
    }

    // Process props
    for prop in el.props.iter() {
        match prop {
            PropNode::Directive(dir) => {
                if dir.name == "slot" {
                    continue;
                }
                if dir.name == "show" {
                    if let Some(ref exp) = dir.exp
                        && let ExpressionNode::Simple(s) = exp
                    {
                        let node = SimpleExpressionNode::from_node(s);
                        v_show_exp = Some(Box::new_in(node, &ctx.allocator));
                    }
                    continue;
                }
                if dir.name == "bind" {
                    if let Some(ref arg) = dir.arg {
                        if let ExpressionNode::Simple(key_exp) = arg {
                            if key_exp.is_static && key_exp.content == "key" {
                                continue;
                            }
                            if key_exp.is_static && is_runtime_only_attr(key_exp.content) {
                                has_template_ref |= key_exp.content == "ref";
                                continue;
                            }
                            if kind == ComponentKind::Dynamic
                                && key_exp.is_static
                                && key_exp.content == "is"
                            {
                                if !is_selected {
                                    is_selected = true;
                                    if let Some(ref exp) = dir.exp
                                        && let ExpressionNode::Simple(val_exp) = exp
                                    {
                                        let mut node = SimpleExpressionNode::from_node(val_exp);
                                        if ctx.jsx_closure {
                                            node.const_type = val_exp.const_type;
                                        }
                                        is_expr = Some(Box::new_in(node, &ctx.allocator));
                                    }
                                }
                                continue;
                            }
                            let key_node = if dir.modifiers.is_empty() {
                                SimpleExpressionNode::from_node(key_exp)
                            } else {
                                modified_prop_key(ctx, key_exp, &dir.modifiers)
                            };
                            let key = Box::new_in(key_node, &ctx.allocator);
                            let mut values = Vec::new_in(&ctx.allocator);
                            if let Some(ref exp) = dir.exp
                                && let ExpressionNode::Simple(val_exp) = exp
                            {
                                let val_node = SimpleExpressionNode::from_node(val_exp);
                                values.push(Box::new_in(val_node, &ctx.allocator));
                            }
                            props.push(IRProp::new(key, values, true));
                        }
                    } else if let Some(ref exp) = dir.exp
                        && let ExpressionNode::Simple(val_exp) = exp
                    {
                        let key_node = SimpleExpressionNode::new("$", true, SourceLocation::STUB);
                        let key = Box::new_in(key_node, &ctx.allocator);
                        let mut values = Vec::new_in(&ctx.allocator);
                        let val_node = SimpleExpressionNode::from_node(val_exp);
                        values.push(Box::new_in(val_node, &ctx.allocator));
                        props.push(IRProp::new(key, values, true));
                    }
                } else if dir.name == "on" {
                    if let Some(ref arg) = dir.arg
                        && let ExpressionNode::Simple(event_exp) = arg
                    {
                        let modifiers: Option<&crate::ir::EventModifiers<'a>> =
                            (!dir.modifiers.is_empty()).then(|| {
                                let modifiers = crate::ir::EventModifiers::from_names(
                                    ctx.allocator,
                                    event_exp.is_static.then_some(event_exp.content),
                                    dir.modifiers.iter().map(|modifier| modifier.content),
                                );
                                &*ctx.allocator.as_oxc().alloc(modifiers)
                            });
                        let mut key_node = if event_exp.is_static {
                            let on_name = vize_atelier_core::steps::create_on_name(
                                modifiers.map_or(event_exp.content, |modifiers| {
                                    modifiers.event_name(event_exp.content)
                                }),
                            );
                            SimpleExpressionNode::new(
                                ctx.allocator.alloc_str(&on_name),
                                true,
                                event_exp.loc.clone(),
                            )
                        } else {
                            SimpleExpressionNode::from_node(event_exp)
                        };
                        key_node.is_handler_key = true;
                        let key = Box::new_in(key_node, &ctx.allocator);
                        let mut values = Vec::new_in(&ctx.allocator);
                        if let Some(ref exp) = dir.exp
                            && let ExpressionNode::Simple(val_exp) = exp
                        {
                            let val_node = SimpleExpressionNode::from_node(val_exp);
                            values.push(Box::new_in(val_node, &ctx.allocator));
                        }
                        let mut prop = IRProp::new(key, values, true);
                        prop.handler_modifiers = modifiers;
                        props.push(prop);
                    }
                } else if matches!(dir.name, "text" | "html") {
                    // Content directives become the props that write the
                    // component root's content, as upstream lowers them.
                    if let Some(ExpressionNode::Simple(value)) = &dir.exp {
                        let (name, kind) = if dir.name == "text" {
                            ("textContent", crate::ir::PropValueKind::DisplayString)
                        } else {
                            ("innerHTML", crate::ir::PropValueKind::Expression)
                        };
                        let key = SimpleExpressionNode::new(name, true, dir.loc.clone());
                        let mut values = Vec::new_in(&ctx.allocator);
                        values.push(Box::new_in(
                            SimpleExpressionNode::from_node(value),
                            &ctx.allocator,
                        ));
                        props.push(
                            IRProp::new(Box::new_in(key, &ctx.allocator), values, true)
                                .with_value_kind(kind),
                        );
                    }
                } else if dir.name == "model" {
                    transform_component_v_model(ctx, dir, &mut props);
                } else if dir.name == "slots"
                    && dir.arg.is_none()
                    && let Some(ExpressionNode::Simple(value)) = &dir.exp
                {
                    let key = SimpleExpressionNode::new("$slots", true, dir.loc.clone());
                    let mut values = Vec::new_in(&ctx.allocator);
                    values.push(Box::new_in(
                        SimpleExpressionNode::from_node(value),
                        &ctx.allocator,
                    ));
                    props.push(
                        IRProp::new(Box::new_in(key, &ctx.allocator), values, true)
                            .with_value_kind(crate::ir::PropValueKind::ForwardedSlots),
                    );
                }
            }
            PropNode::Attribute(attr) => {
                if is_runtime_only_attr(attr.name) {
                    has_template_ref |= attr.name == "ref";
                    continue;
                }
                // `<component is="a">` names its component statically; it is
                // resolved once instead of being forwarded as a prop.
                if kind == ComponentKind::Dynamic && attr.name == "is" {
                    if !is_selected {
                        is_selected = true;
                        let value = attr.value.as_ref().map_or("", |value| value.content);
                        let node = SimpleExpressionNode::new(value, true, SourceLocation::STUB);
                        is_expr = Some(Box::new_in(node, &ctx.allocator));
                    }
                    continue;
                }
                let key_node = SimpleExpressionNode::new(attr.name, true, SourceLocation::STUB);
                let key = Box::new_in(key_node, &ctx.allocator);
                let mut values = Vec::new_in(&ctx.allocator);
                if let Some(ref value) = attr.value {
                    let val_node =
                        SimpleExpressionNode::new(value.content, true, SourceLocation::STUB);
                    values.push(Box::new_in(val_node, &ctx.allocator));
                }
                props.push(IRProp::new(key, values, true));
            }
        }
    }

    // Process children to create slots
    ctx.slot_content_depth += 1;
    if has_v_slot_on_component {
        let slot_block = transform_children(ctx, &el.children);
        let fn_exp = slot_props_expr.map(|expr| {
            let text = ctx.allocator.alloc_str(&expr);
            let node = SimpleExpressionNode::new(text, false, SourceLocation::STUB);
            Box::new_in(node, &ctx.allocator)
        });
        slots.push(IRSlot {
            nonstable: false,
            name: Box::new_in(own_slot_name, &ctx.allocator),
            fn_exp,
            control: None,
            block: slot_block,
        });
    } else if !el.children.is_empty() {
        let has_named_slots = el.children.iter().any(structural_slots::is_slot);
        if has_named_slots {
            let mut has_implicit_default = false;
            for child in &el.children {
                if let Some(slot) = structural_slots::lower(ctx, child) {
                    has_dynamic_slot |= slot.dynamic();
                    slots.push(slot);
                } else {
                    has_implicit_default |= implicit_slot::is_meaningful(child);
                }
            }
            if has_implicit_default
                && !slots
                    .iter()
                    .any(|slot| slot.name.is_static && slot.name.content == "default")
            {
                slots.push(implicit_slot::lower(ctx, &el.children));
            }
        } else {
            let slot_block = transform_children(ctx, &el.children);
            let name_exp = SimpleExpressionNode::new("default", true, SourceLocation::STUB);
            slots.push(IRSlot {
                nonstable: false,
                name: Box::new_in(name_exp, &ctx.allocator),
                fn_exp: None,
                control: None,
                block: slot_block,
            });
        }
    }
    ctx.slot_content_depth -= 1;
    let layout = SlotLayout::new(&ctx.templates, &ctx.element_template_map);
    for slot in slots.iter_mut() {
        finish_slot(slot, &layout);
    }

    let element_id = existing_id.unwrap_or_else(|| ctx.next_id());

    // Under `v-once`, on the component or on an ancestor, the runtime reads
    // each prop and slot getter a single time.
    let once = ctx.is_non_reactive()
        || el
            .props
            .iter()
            .any(|prop| matches!(prop, PropNode::Directive(directive) if directive.name == "once"));

    let asset = kind == ComponentKind::Regular;
    // A bare JSX identifier can carry an actual semantic immutability proof.
    // Preserve the value expression while making the shared block/slot layout
    // static too; changing only the creation helper leaves dynamic boundaries.
    let kind = if ctx.jsx_closure
        && kind == ComponentKind::Dynamic
        && is_expr.as_ref().is_some_and(|expression| {
            expression.const_type == vize_atelier_core::ConstantType::CanSkipPatch
        }) {
        ComponentKind::Regular
    } else {
        kind
    };
    let create_component = CreateComponentIRNode {
        id: element_id,
        tag: el.tag,
        props,
        slots,
        asset,
        once,
        dynamic_slots: has_dynamic_slot,
        kind,
        is_expr,
        v_show: v_show_exp,
        parent,
        anchor,
    };

    block
        .operation
        .push(OperationNode::CreateComponent(create_component));
    if has_template_ref {
        transform_template_ref(ctx, el, element_id, block);
    }
    for prop in &el.props {
        if let PropNode::Directive(dir) = prop
            && !matches!(
                dir.name,
                "bind"
                    | "on"
                    | "model"
                    | "slot"
                    | "show"
                    | "once"
                    | "memo"
                    | "cloak"
                    | "pre"
                    | "if"
                    | "else"
                    | "else-if"
                    | "for"
                    | "text"
                    | "html"
                    | "slots"
            )
        {
            super::super::directive::transform_directive(ctx, dir, element_id, el, block);
        }
    }
    if add_return {
        block.returns.push(element_id);
    }
}
