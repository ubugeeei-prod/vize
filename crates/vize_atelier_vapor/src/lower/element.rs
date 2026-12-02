//! Element transformation dispatch for Vapor IR lowering.

mod component;
mod deferred;
mod event_prop;
mod insertion;
mod outlet;
pub(super) use outlet::transform_slot;
use outlet::{get_slot_outlet_name, get_slot_outlet_props, lower_fallback};
pub(super) mod template;

use vize_carton::{Box, String, Vec, ensure_sufficient_stack};

use crate::ir::{
    BlockIRNode, ChildRefIRNode, ComponentKind, CreateComponentIRNode, IRProp, IRSlot,
    NextRefIRNode, OperationNode, PropValueKind, SetTemplateRefIRNode, SlotOutletIRNode,
};
use vize_atelier_core::{
    ElementNode, ElementType, ExpressionNode, PropNode, SimpleExpressionNode, SourceLocation,
    TemplateChildNode,
};

use self::{
    component::transform_component,
    deferred::{
        transform_element_with_control_flow_children, transform_element_with_dynamic_children,
    },
    template::transform_template_ref,
};

use super::{
    context::TransformContext,
    control::{
        transform_for_node, transform_for_node_into_parent, transform_if_node,
        transform_if_node_into_parent,
    },
    directive::transform_directive,
    text::{transform_interpolation, transform_text, transform_text_children},
    transform_children,
};

/// An SVG `pre` needs DOM namespace creation rather than HTML template parsing.
pub(in crate::lower) fn uses_plain_element(el: &ElementNode<'_>) -> bool {
    el.ns == vize_atelier_core::Namespace::Svg
        && el.tag == "pre"
        && el.tag_type == ElementType::Element
}

/// Lower an element-like AST node into Vapor IR operations.
pub(super) fn transform_element_unkeyed<'a>(
    ctx: &mut TransformContext<'a>,
    el: &ElementNode<'a>,
    block: &mut BlockIRNode<'a>,
) {
    let non_reactive =
        super::key::classify(el, ctx.is_key_non_reactive(), false, ctx.split_nesting);
    transform_classified_element(ctx, el, block, non_reactive);
}

pub(super) fn transform_classified_element<'a>(
    ctx: &mut TransformContext<'a>,
    el: &ElementNode<'a>,
    block: &mut BlockIRNode<'a>,
    non_reactive: super::key::DirectiveAnalysis<'a, '_>,
) {
    if let Some(memo_warning) = non_reactive.memo_warning {
        ctx.push_warning(memo_warning);
    }
    let entered_non_reactive = non_reactive.should_lower_as_once;
    if entered_non_reactive {
        ctx.enter_non_reactive_scope();
    }

    // Template elements don't consume an ID - they just wrap children
    if el.tag_type == ElementType::Template {
        let children = vize_atelier_core::walk_probe::vapor_children(&el.children).as_slice();
        let mut index = 0;
        while let Some(child) = children.get(index) {
            if let Some(run) = super::text_run(children.get(index..).unwrap_or_default()) {
                super::transform_combined_block_text(ctx, run, block);
                index += run.len();
                continue;
            }
            index += 1;
            match child {
                TemplateChildNode::Element(child_el) => {
                    ensure_sufficient_stack(|| super::key::transform_element(ctx, child_el, block));
                }
                TemplateChildNode::Text(text) => {
                    transform_text(ctx, text, block);
                }
                TemplateChildNode::Interpolation(interp) => {
                    transform_interpolation(ctx, interp, block);
                }
                TemplateChildNode::If(if_node) => {
                    transform_if_node(ctx, if_node, block);
                }
                TemplateChildNode::For(for_node) => {
                    transform_for_node(ctx, for_node, block);
                }
                _ => {}
            }
        }
        if entered_non_reactive {
            ctx.exit_non_reactive_scope();
        }
        return;
    }

    if uses_plain_element(el) {
        transform_component(ctx, el, block, None, None, None, true);
        if entered_non_reactive {
            ctx.exit_non_reactive_scope();
        }
        return;
    }

    // Check if this element has non-static children that require
    // deferred ID allocation (so inner templates/IDs come first).
    let has_control_flow_children = non_reactive.has_control_flow_children;
    let has_dynamic_element_children = non_reactive.has_dynamic_element_children;

    if has_dynamic_element_children {
        // Dynamic element children: allocate child IDs first, then parent ID.
        // Use child/next navigation instead of separate templates.
        transform_element_with_dynamic_children(ctx, el, block, non_reactive.into_template());
        if entered_non_reactive {
            ctx.exit_non_reactive_scope();
        }
        return;
    }

    if has_control_flow_children {
        // Control flow children (v-if/v-for): defer parent ID and template
        // allocation until after children, so inner IDs/templates come first.
        transform_element_with_control_flow_children(ctx, el, block, non_reactive.into_template());
        if entered_non_reactive {
            ctx.exit_non_reactive_scope();
        }
        return;
    }

    // Components handle their own ID allocation (slots consume IDs before the component)
    // Also handle <component :is="..."> (dynamic component) which the parser classifies as Element
    if el.tag_type == ElementType::Component || el.tag == "component" {
        transform_component(ctx, el, block, None, None, None, true);
        if entered_non_reactive {
            ctx.exit_non_reactive_scope();
        }
        return;
    }

    let element_id = ctx.next_id();

    match el.tag_type {
        ElementType::Element => {
            let template = ctx.element_template(non_reactive.into_template());

            // Process props and events
            for prop in el.props.iter() {
                match prop {
                    PropNode::Directive(dir) => {
                        transform_directive(ctx, dir, element_id, el, block);
                    }
                    PropNode::Attribute(_attr) => {
                        // Static attributes are included in the template
                    }
                }
            }

            transform_template_ref(ctx, el, element_id, block);

            transform_text_children(ctx, &el.children, element_id, block);

            // Register template (no deferred children to process)
            ctx.add_element_template(element_id, template, el);
        }
        ElementType::Component => {
            let mut props = Vec::new_in(&ctx.allocator);
            let slots = Vec::new_in(&ctx.allocator);

            // Process props (v-bind and v-on directives, and static attributes)
            for prop in el.props.iter() {
                match prop {
                    PropNode::Directive(dir) => {
                        if dir.name == "bind" {
                            // v-bind -> prop, v-bind="obj" -> ordered spread source
                            if let Some(ref arg) = dir.arg {
                                if let ExpressionNode::Simple(key_exp) = arg {
                                    let key_node = SimpleExpressionNode::from_node(key_exp);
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
                                let key_node =
                                    SimpleExpressionNode::new("$", true, SourceLocation::STUB);
                                let key = Box::new_in(key_node, &ctx.allocator);
                                let mut values = Vec::new_in(&ctx.allocator);
                                let val_node = SimpleExpressionNode::from_node(val_exp);
                                values.push(Box::new_in(val_node, &ctx.allocator));

                                props.push(IRProp::new(key, values, true));
                            }
                        } else if dir.name == "on" {
                            // v-on -> onXxx prop
                            if let Some(ref arg) = dir.arg
                                && let ExpressionNode::Simple(event_exp) = arg
                            {
                                let event_name = event_exp.content;
                                let on_name = if event_name.is_empty() {
                                    String::from("on")
                                } else {
                                    let mut s = String::from("on");
                                    let mut chars = event_name.chars();
                                    if let Some(c) = chars.next() {
                                        s.push(c.to_ascii_uppercase());
                                    }
                                    for c in chars {
                                        s.push(c);
                                    }
                                    s
                                };

                                let key_node = SimpleExpressionNode::new(
                                    ctx.allocator.alloc_str(&on_name),
                                    true,
                                    event_exp.loc.clone(),
                                );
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
                        } else if dir.name == "model" {
                            // v-model -> modelValue + onUpdate:modelValue props
                            let binding = if let Some(ref exp) = dir.exp {
                                match exp {
                                    ExpressionNode::Simple(s) => String::new(s.content),
                                    _ => String::from(""),
                                }
                            } else {
                                String::from("")
                            };

                            // Determine prop name from argument (default: "modelValue")
                            let prop_name = dir
                                .arg
                                .as_ref()
                                .map(|arg| match arg {
                                    ExpressionNode::Simple(s) => String::new(s.content),
                                    _ => String::from("modelValue"),
                                })
                                .unwrap_or_else(|| String::from("modelValue"));

                            // Add modelValue prop
                            let key_node = SimpleExpressionNode::new(
                                ctx.allocator.alloc_str(&prop_name.clone()),
                                true,
                                SourceLocation::STUB,
                            );
                            let key = Box::new_in(key_node, &ctx.allocator);
                            let mut values = Vec::new_in(&ctx.allocator);
                            let val_node = SimpleExpressionNode::new(
                                ctx.allocator.alloc_str(&binding.clone()),
                                false,
                                SourceLocation::STUB,
                            );
                            values.push(Box::new_in(val_node, &ctx.allocator));
                            props.push(IRProp::new(key, values, true));

                            // Add onUpdate:propName event prop
                            let event_key = {
                                let mut s = String::from("onUpdate:");
                                s.push_str(prop_name.as_str());
                                s
                            };
                            let event_key_node = SimpleExpressionNode::new(
                                ctx.allocator.alloc_str(&event_key),
                                true,
                                SourceLocation::STUB,
                            );
                            let event_key_box = Box::new_in(event_key_node, &ctx.allocator);
                            // Handler getter: the Vapor runtime resolves raw
                            // component props lazily before emit invokes it.
                            let handler_content = {
                                let mut s = String::from("() => _value => (_ctx.");
                                s.push_str(binding.as_str());
                                s.push_str(" = _value)");
                                s
                            };
                            let handler_node = SimpleExpressionNode::new(
                                ctx.allocator.alloc_str(&handler_content),
                                true,
                                SourceLocation::STUB,
                            );
                            let mut handler_values = Vec::new_in(&ctx.allocator);
                            handler_values.push(Box::new_in(handler_node, &ctx.allocator));
                            props.push(
                                IRProp::new(event_key_box, handler_values, true)
                                    .with_value_kind(PropValueKind::RawGetter),
                            );

                            // Add modifiers prop if present
                            if !dir.modifiers.is_empty() {
                                let mod_key_name = if prop_name == "modelValue" {
                                    String::from("modelModifiers")
                                } else {
                                    let mut s = prop_name.clone();
                                    s.push_str("Modifiers");
                                    s
                                };
                                let mod_key_node = SimpleExpressionNode::new(
                                    ctx.allocator.alloc_str(&mod_key_name),
                                    true,
                                    SourceLocation::STUB,
                                );
                                let mod_key = Box::new_in(mod_key_node, &ctx.allocator);
                                // Build modifiers object content
                                let mut mod_content = String::from("() => ({ ");
                                for (i, m) in dir.modifiers.iter().enumerate() {
                                    if i > 0 {
                                        mod_content.push_str(", ");
                                    }
                                    mod_content.push_str(m.content);
                                    mod_content.push_str(": true");
                                }
                                mod_content.push_str(" })");
                                let mod_val_node = SimpleExpressionNode::new(
                                    ctx.allocator.alloc_str(&mod_content),
                                    true,
                                    SourceLocation::STUB,
                                );
                                let mut mod_values = Vec::new_in(&ctx.allocator);
                                mod_values.push(Box::new_in(mod_val_node, &ctx.allocator));
                                props.push(
                                    IRProp::new(mod_key, mod_values, true)
                                        .with_value_kind(PropValueKind::RawGetter),
                                );
                            }
                        }
                    }
                    PropNode::Attribute(attr) => {
                        // Static attribute -> prop
                        let key_node =
                            SimpleExpressionNode::new(attr.name, true, SourceLocation::STUB);
                        let key = Box::new_in(key_node, &ctx.allocator);

                        let mut values = Vec::new_in(&ctx.allocator);
                        if let Some(ref value) = attr.value {
                            let val_node = SimpleExpressionNode::new(
                                value.content,
                                true,
                                SourceLocation::STUB,
                            );
                            values.push(Box::new_in(val_node, &ctx.allocator));
                        }

                        props.push(IRProp::new(key, values, true));
                    }
                }
            }

            let create_component = CreateComponentIRNode {
                id: element_id,
                tag: el.tag,
                props,
                slots,
                asset: true,
                once: false,
                dynamic_slots: false,
                kind: crate::ir::ComponentKind::Regular,
                is_expr: None,
                v_show: None,
                parent: None,
                anchor: None,
            };

            block
                .operation
                .push(OperationNode::CreateComponent(create_component));
        }
        ElementType::Slot => {
            let name = get_slot_outlet_name(ctx, el);
            let (props, has_ref) = get_slot_outlet_props(ctx, el);
            let fallback = lower_fallback(ctx, el);
            let slot_outlet = SlotOutletIRNode {
                flags: 0,
                id: element_id,
                name,
                props,
                fallback,
                parent: None,
                anchor: None,
            };

            block.operation.push(OperationNode::SlotOutlet(slot_outlet));
            if has_ref {
                transform_template_ref(ctx, el, element_id, block);
            }
        }
        ElementType::Template => {
            // Peeled at entry (no DOM element); emit nothing, never an invalid op.
            if entered_non_reactive {
                ctx.exit_non_reactive_scope();
            }
            return;
        }
    }

    block.returns.push(element_id);

    if entered_non_reactive {
        ctx.exit_non_reactive_scope();
    }
}
