//! Directive transformation.
//!
//! Handles v-bind, v-on, v-if, v-for, v-html, v-text, and custom directives.

use vize_carton::{Box, Vec};

use crate::ir::{
    BlockIRNode, DirectiveIRNode, ForIRNode, IRProp, IfIRNode, OperationNode, SetEventIRNode,
    SetHtmlIRNode, SetPropIRNode, SetTextIRNode,
};
use vize_atelier_core::{
    DirectiveNode, ElementNode, ElementType, ExpressionNode, PropNode, SimpleExpressionNode,
    SourceLocation,
};

use super::{context::TransformContext, transform_children};

/// [`super::merged_props::uses_computed_props`], once per element.
fn merged_props(ctx: &mut TransformContext<'_>, el: &ElementNode<'_>) -> bool {
    let address = core::ptr::from_ref(el).addr();
    match ctx.merged_props_of {
        Some((of, merged)) if of == address => merged,
        _ => {
            let merged = super::merged_props::uses_computed_props(el);
            ctx.merged_props_of = Some((address, merged));
            merged
        }
    }
}

/// Transform directive
pub(crate) fn transform_directive<'a>(
    ctx: &mut TransformContext<'a>,
    dir: &DirectiveNode<'a>,
    element_id: usize,
    el: &ElementNode<'a>,
    block: &mut BlockIRNode<'a>,
) {
    if dir.name == "bind" && merged_props(ctx, el) {
        super::merged_props::transform(ctx, dir, element_id, el, block);
        return;
    }
    match dir.name {
        "bind" => {
            if let Some(ref arg) = dir.arg
                && let ExpressionNode::Simple(key_exp) = arg
                && key_exp.content == "key"
            {
                return;
            }

            if let Some(ref arg) = dir.arg {
                if let ExpressionNode::Simple(key_exp) = arg {
                    if el.tag_type == ElementType::Element
                        && matches!(key_exp.content, "ref" | "ref_for" | "ref_key")
                    {
                        return;
                    }

                    // Dynamic attribute name (e.g. :[attr]="value") -> SetDynamicProps
                    if !key_exp.is_static {
                        if let Some(ref exp) = dir.exp
                            && let ExpressionNode::Simple(val_exp) = exp
                        {
                            let mut props = Vec::new_in(&ctx.allocator);
                            // Create an expression that represents { [key]: value }
                            let obj_content = {
                                let mut s = vize_carton::String::from("{ [");
                                s.push_str(key_exp.content);
                                s.push_str("]: ");
                                s.push_str(val_exp.content);
                                s.push_str(" }");
                                s
                            };
                            let obj = ctx.allocator.alloc_str(&obj_content);
                            let node = SimpleExpressionNode::new(obj, false, key_exp.loc.clone());
                            props.push(Box::new_in(node, &ctx.allocator));

                            let set_dynamic = crate::ir::SetDynamicPropsIRNode {
                                element: element_id,
                                props,
                                is_event: false,
                                namespace: el.ns,
                            };
                            ctx.push_dynamic_operation(
                                block,
                                OperationNode::SetDynamicProps(set_dynamic),
                            );
                        }
                        return;
                    }

                    let (key_content, has_camel, has_prop) =
                        super::merged_props::static_binding_key(ctx, dir, key_exp.content);
                    let key_node = SimpleExpressionNode::new(
                        key_content,
                        key_exp.is_static,
                        key_exp.loc.clone(),
                    );
                    let key = Box::new_in(key_node, &ctx.allocator);

                    let values = if let Some(ExpressionNode::Simple(val_exp)) = &dir.exp {
                        let mut v = Vec::new_in(&ctx.allocator);
                        let val_node = SimpleExpressionNode::from_node(val_exp);
                        v.push(Box::new_in(val_node, &ctx.allocator));
                        v
                    } else {
                        Vec::new_in(&ctx.allocator)
                    };

                    let final_values = if matches!(key_exp.content, "class" | "style") {
                        merge_static_binding(ctx, el, key_exp.content, values)
                    } else {
                        values
                    };

                    let set_prop = SetPropIRNode {
                        element: element_id,
                        prop: IRProp::new(key, final_values, el.tag_type == ElementType::Component),
                        tag: el.tag,
                        namespace: el.ns,
                        camel: has_camel,
                        prop_modifier: has_prop,
                    };

                    ctx.push_dynamic_operation(block, OperationNode::SetProp(set_prop));
                }
            } else {
                // v-bind without arg = v-bind object (v-bind="attrs")
                if let Some(ExpressionNode::Simple(val_exp)) = &dir.exp {
                    let mut props = Vec::new_in(&ctx.allocator);
                    let val_node = SimpleExpressionNode::from_node(val_exp);
                    props.push(Box::new_in(val_node, &ctx.allocator));

                    let set_dynamic = crate::ir::SetDynamicPropsIRNode {
                        element: element_id,
                        props,
                        is_event: false,
                        namespace: el.ns,
                    };
                    ctx.push_dynamic_operation(block, OperationNode::SetDynamicProps(set_dynamic));
                }
            }
        }
        "on" => {
            if let Some(ref arg) = dir.arg {
                if let ExpressionNode::Simple(key_exp) = arg {
                    let key_node = SimpleExpressionNode::from_node(key_exp);
                    let key = Box::new_in(key_node, &ctx.allocator);

                    let value = if let Some(ExpressionNode::Simple(val_exp)) = &dir.exp {
                        let val_node = SimpleExpressionNode::from_node(val_exp);
                        Some(Box::new_in(val_node, &ctx.allocator))
                    } else {
                        None
                    };

                    // Most listeners have no modifiers. Preserve their event name
                    // without classifying keyboard aliases or scanning mouse guards.
                    let (modifiers, event_name) = if dir.modifiers.is_empty() {
                        (
                            crate::ir::EventModifiers::new(ctx.allocator),
                            key_exp.content,
                        )
                    } else {
                        let modifiers = crate::ir::EventModifiers::from_names(
                            ctx.allocator,
                            key_exp.is_static.then_some(key_exp.content),
                            dir.modifiers.iter().map(|modifier| modifier.content),
                        );
                        let event_name = if key_exp.is_static {
                            modifiers.event_name(key_exp.content)
                        } else {
                            key_exp.content
                        };
                        (modifiers, event_name)
                    };
                    let mut key = key;
                    key.content = event_name;
                    let is_dynamic = !key_exp.is_static;

                    // Delegate only on request, as Vue's compiler does.
                    let requested = dir.modifiers.iter().any(|m| m.content == "delegate");
                    let stopped = requested
                        && !is_dynamic
                        && el.props.iter().any(|prop| match prop {
                            vize_atelier_core::PropNode::Directive(other) if other.name == "on" => {
                                match &other.arg {
                                    Some(ExpressionNode::Simple(arg)) if arg.is_static => {
                                        crate::ir::EventModifiers::from_names(
                                            ctx.allocator,
                                            Some(arg.content),
                                            other.modifiers.iter().map(|modifier| modifier.content),
                                        )
                                        .stops(arg.content, event_name)
                                    }
                                    _ => false,
                                }
                            }
                            _ => false,
                        });
                    let delegate =
                        !is_dynamic && modifiers.delegates(requested, event_name, stopped);

                    let set_event = SetEventIRNode {
                        element: element_id,
                        key,
                        value,
                        modifiers,
                        delegate,
                        // A computed event name in a `v-once` subtree is
                        // evaluated only at mount, while its handler closure
                        // continues to observe the current render context.
                        effect: is_dynamic && !ctx.is_non_reactive(),
                    };

                    block.operation.push(OperationNode::SetEvent(set_event));
                }
            } else {
                // v-on without arg = v-on object (v-on="handlers")
                if let Some(ref exp) = dir.exp
                    && let ExpressionNode::Simple(val_exp) = exp
                {
                    let mut values = Vec::new_in(&ctx.allocator);
                    let val_node = SimpleExpressionNode::from_node(val_exp);
                    values.push(Box::new_in(val_node, &ctx.allocator));

                    let set_dynamic = crate::ir::SetDynamicPropsIRNode {
                        element: element_id,
                        props: values,
                        is_event: true,
                        namespace: el.ns,
                    };
                    ctx.push_dynamic_operation(block, OperationNode::SetDynamicProps(set_dynamic));
                }
            }
        }
        "if" => {
            // v-if
            if let Some(ref exp) = dir.exp
                && let ExpressionNode::Simple(cond_exp) = exp
            {
                let cond_node = SimpleExpressionNode::from_node(cond_exp);
                let condition = Box::new_in(cond_node, &ctx.allocator);
                let positive = transform_children(ctx, &el.children);

                let if_node = IfIRNode {
                    id: ctx.next_id(),
                    condition,
                    positive,
                    negative: None,
                    once: false,
                    parent: None,
                    anchor: None,
                };

                block
                    .operation
                    .push(OperationNode::If(Box::new_in(if_node, &ctx.allocator)));
            }
        }
        "for" => {
            if let Some(ref exp) = dir.exp
                && let ExpressionNode::Simple(source_exp) = exp
            {
                let source_node = SimpleExpressionNode::from_node(source_exp);
                let source = Box::new_in(source_node, &ctx.allocator);
                let render = transform_children(ctx, &el.children);

                let for_node = ForIRNode {
                    id: ctx.next_id(),
                    source,
                    value: None,
                    key: None,
                    index: None,
                    key_prop: None,
                    render,
                    once: false,
                    component: el.tag_type == ElementType::Component,
                    only_child: false,
                    wrapped_rows: false,
                    parent: None,
                    anchor: None,
                    match_scope: false,
                };

                block
                    .operation
                    .push(OperationNode::For(Box::new_in(for_node, &ctx.allocator)));
            }
        }
        "html" => {
            // v-html
            if let Some(ref exp) = dir.exp
                && let ExpressionNode::Simple(val_exp) = exp
            {
                let val_node = SimpleExpressionNode::from_node(val_exp);
                let value = Box::new_in(val_node, &ctx.allocator);
                let set_html = SetHtmlIRNode {
                    element: element_id,
                    value,
                };

                ctx.push_dynamic_operation(block, OperationNode::SetHtml(set_html));
            }
        }
        "text" => {
            if let Some(ref exp) = dir.exp
                && let ExpressionNode::Simple(val_exp) = exp
            {
                let mut values = Vec::new_in(&ctx.allocator);
                let val_node = SimpleExpressionNode::from_node(val_exp);
                values.push(Box::new_in(val_node, &ctx.allocator));

                let set_text = SetTextIRNode {
                    element: element_id,
                    is_element: true,
                    values,
                };

                ctx.push_dynamic_operation(block, OperationNode::SetText(set_text));
            }
        }
        "once" => {}
        "memo" => {}
        "show" => {
            // v-show - builtin directive
            let new_dir = clone_directive(ctx, dir);

            let dir_node = DirectiveIRNode {
                element: element_id,
                dir: Box::new_in(new_dir, &ctx.allocator),
                name: "vShow",
                builtin: true,
                tag: el.tag,
                input_type: get_static_attr(el, "type"),
            };

            block.operation.push(OperationNode::Directive(dir_node));
        }
        "cloak" => {
            let new_dir = clone_directive(ctx, dir);

            let dir_node = DirectiveIRNode {
                element: element_id,
                dir: Box::new_in(new_dir, &ctx.allocator),
                name: "vCloak",
                builtin: true,
                tag: el.tag,
                input_type: get_static_attr(el, "type"),
            };

            block.operation.push(OperationNode::Directive(dir_node));
        }
        "model" => {
            // v-model - builtin directive
            let new_dir = clone_directive(ctx, dir);

            let dir_node = DirectiveIRNode {
                element: element_id,
                dir: Box::new_in(new_dir, &ctx.allocator),
                name: "model",
                builtin: true,
                tag: el.tag,
                input_type: get_static_attr(el, "type"),
            };

            block.operation.push(OperationNode::Directive(dir_node));
        }
        _ => {
            // Custom directive - preserve the original payload for codegen parity.
            let new_dir = clone_directive(ctx, dir);

            let dir_node = DirectiveIRNode {
                element: element_id,
                dir: Box::new_in(new_dir, &ctx.allocator),
                name: dir.name,
                builtin: false,
                tag: el.tag,
                input_type: "",
            };

            block.operation.push(OperationNode::Directive(dir_node));
        }
    }
}

fn clone_directive<'a>(ctx: &TransformContext<'a>, dir: &DirectiveNode<'a>) -> DirectiveNode<'a> {
    let mut new_dir = DirectiveNode::new(ctx.allocator, dir.name, dir.loc.clone());
    new_dir.raw_name = dir.raw_name;
    new_dir.shorthand = dir.shorthand;
    new_dir.exp = clone_expression(ctx, dir.exp.as_ref());
    new_dir.arg = clone_expression(ctx, dir.arg.as_ref());

    for modifier in dir.modifiers.iter() {
        new_dir
            .modifiers
            .push(SimpleExpressionNode::from_node(modifier));
    }

    new_dir
}

fn clone_expression<'a>(
    ctx: &TransformContext<'a>,
    expr: Option<&ExpressionNode<'a>>,
) -> Option<ExpressionNode<'a>> {
    let expr = expr?;

    Some(match expr {
        ExpressionNode::Simple(simple) => {
            let cloned = SimpleExpressionNode::from_node(simple);
            ExpressionNode::Simple(Box::new_in(cloned, &ctx.allocator))
        }
        ExpressionNode::Compound(compound) => {
            let text = compound.loc.span.slice(ctx.source);
            let cloned = SimpleExpressionNode::new(text, false, compound.loc.clone());
            ExpressionNode::Simple(Box::new_in(cloned, &ctx.allocator))
        }
    })
}

/// Keep the static class or style before its dynamic binding. A valueless
/// attribute is `""`, matching official Vapor. Order stays static-first.
fn merge_static_binding<'a>(
    ctx: &mut TransformContext<'a>,
    el: &ElementNode<'a>,
    name: &str,
    dynamic_values: Vec<'a, Box<'a, SimpleExpressionNode<'a>>>,
) -> Vec<'a, Box<'a, SimpleExpressionNode<'a>>> {
    let static_value = el.props.iter().find_map(|p| {
        if let PropNode::Attribute(attr) = p
            && attr.name == name
        {
            return Some(match &attr.value {
                Some(value) => value.content,
                None => "",
            });
        }
        None
    });

    if let Some(static_val) = static_value {
        let mut merged = Vec::new_in(&ctx.allocator);
        let static_node = SimpleExpressionNode::new(static_val, true, SourceLocation::STUB);
        merged.push(Box::new_in(static_node, &ctx.allocator));
        for v in dynamic_values.into_iter() {
            merged.push(v);
        }
        merged
    } else {
        dynamic_values
    }
}

/// Get a static attribute value from an element
fn get_static_attr<'a>(el: &ElementNode<'a>, attr_name: &str) -> &'a str {
    for prop in el.props.iter() {
        if let PropNode::Attribute(attr) = prop
            && attr.name == attr_name
            && let Some(ref value) = attr.value
        {
            return value.content;
        }
    }
    ""
}
