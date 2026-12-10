//! Element helper functions and predicates.
//!
//! Utility functions for checking element properties like directives,
//! renderable props, and special element types.

use crate::{
    DirectiveNode, ElementNode, ElementType, ExpressionNode, Namespace, PropNode, TemplateChildNode,
};
use vize_l0::{ensure_sufficient_stack, is_builtin_directive};

use super::super::{
    context::CodegenContext, node::generate_node, props::is_supported_directive,
    v_for::generate_for, v_if::generate_if,
};

/// A Babel-style spread with an authored dynamic class must reach Vue's
/// normalizing vnode factory after JavaScript has resolved prop precedence.
pub(super) fn needs_babel_class_normalization(ctx: &CodegenContext, el: &ElementNode<'_>) -> bool {
    if ctx.merge_props || !ctx.jsx_class || ctx.vnode_factory.is_some() {
        return false;
    }
    let mut spread = false;
    let mut class = false;
    for prop in &el.props {
        if let PropNode::Directive(dir) = prop
            && dir.name == "bind"
        {
            spread |= dir.arg.is_none();
            class |= matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == "class");
        }
    }
    spread && class
}

/// Check if element has v-once directive
pub fn has_v_once(el: &ElementNode<'_>) -> bool {
    el.props.iter().any(|prop| {
        if let PropNode::Directive(dir) = prop {
            dir.name == "once"
        } else {
            false
        }
    })
}

/// Check if a template child node is whitespace-only text or a comment.
/// Used to skip generating empty default slots for components.
pub(crate) fn is_whitespace_or_comment(child: &TemplateChildNode<'_>) -> bool {
    match child {
        TemplateChildNode::Text(t) => t.content.trim().is_empty(),
        TemplateChildNode::Comment(_) => true,
        _ => false,
    }
}

/// Check if element has v-show directive
pub fn has_vshow_directive(el: &ElementNode<'_>) -> bool {
    el.props.iter().any(|prop| {
        if let PropNode::Directive(dir) = prop {
            dir.name == "show" && dir.exp.is_some()
        } else {
            false
        }
    })
}

/// Check if element has custom directives
pub fn has_custom_directives(el: &ElementNode<'_>) -> bool {
    el.props.iter().any(|prop| {
        if let PropNode::Directive(dir) = prop {
            !is_builtin_directive(dir.name)
        } else {
            false
        }
    })
}

/// Get custom directives from element
pub fn get_custom_directives<'a, 'b>(el: &'b ElementNode<'a>) -> Vec<&'b DirectiveNode<'a>> {
    el.props
        .iter()
        .filter_map(|prop| {
            if let PropNode::Directive(dir) = prop
                && !is_builtin_directive(dir.name)
            {
                return Some(dir.as_ref());
            }
            None
        })
        .collect()
}

/// Check if native element has v-model directive
pub fn has_vmodel_directive(el: &ElementNode<'_>) -> bool {
    // Only native elements use withDirectives for v-model
    if el.tag_type != ElementType::Element {
        return false;
    }
    // Only input, textarea, select support v-model
    if !matches!(el.tag, "input" | "textarea" | "select") {
        return false;
    }
    el.props.iter().any(|prop| {
        if let PropNode::Directive(dir) = prop {
            dir.name == "model"
        } else {
            false
        }
    })
}

/// Get v-model directive from element
pub(crate) fn get_vmodel_directive<'a, 'b>(
    el: &'b ElementNode<'a>,
) -> Option<&'b DirectiveNode<'a>> {
    el.props.iter().find_map(|prop| {
        if let PropNode::Directive(dir) = prop
            && dir.name == "model"
        {
            return Some(dir.as_ref());
        }
        None
    })
}

/// Check if a prop is the `is` attribute or `:is` binding (used by dynamic components)
pub(crate) fn is_is_prop(p: &PropNode<'_>) -> bool {
    match p {
        PropNode::Attribute(attr) => attr.name == "is",
        PropNode::Directive(dir) => {
            if dir.name == "bind"
                && let Some(ExpressionNode::Simple(arg)) = &dir.arg
            {
                return arg.content == "is";
            }
            false
        }
    }
}

/// Check if an element should compile through resolveDynamicComponent().
pub(crate) fn is_dynamic_component(el: &ElementNode<'_>, source: &str) -> bool {
    (el.tag == "component" || (el.tag == "Component" && el.props.iter().any(is_is_prop)))
        && (vize_l0::general::is_authored_tag(source, el.loc.span, el.tag)
            || el.props.iter().any(|prop| {
                // JSX value tags retain the original name span for bind:is.
                // A cast's real attributes begin after that opening name.
                is_is_prop(prop) && prop.loc().span.start == el.loc.span.start.saturating_add(1)
            }))
}

/// Check if a single prop is renderable (not v-show or unsupported directive)
pub(crate) fn is_renderable_prop(prop: &PropNode<'_>) -> bool {
    match prop {
        PropNode::Attribute(_) => true,
        PropNode::Directive(dir) => is_supported_directive(dir),
    }
}

/// Check if element has any renderable props
pub fn has_renderable_props(el: &ElementNode<'_>) -> bool {
    el.props.iter().any(|prop| is_renderable_prop(prop))
}

/// Check if an element has a static-arg dynamic key binding (`:key="..."`).
pub(crate) fn has_dynamic_key_binding(el: &ElementNode<'_>) -> bool {
    el.props.iter().any(|prop| {
        matches!(
            prop,
            PropNode::Directive(dir)
                if dir.name == "bind"
                    && dir.exp.is_some()
                    && matches!(
                        dir.arg.as_ref(),
                        Some(ExpressionNode::Simple(arg))
                            if arg.is_static && arg.content == "key"
                    )
        )
    })
}

/// Check whether a native element needs its own block to enter or leave an
/// SVG/MathML namespace boundary. A namespace change in a direct child also
/// promotes the parent. An authored conditional `<template>` owns its branch
/// block, so its descendants do not promote the wrapper around the template.
pub(crate) fn crosses_namespace_boundary(ctx: &CodegenContext, el: &ElementNode<'_>) -> bool {
    el.tag_type == ElementType::Element
        && (el.ns != ctx.parent_ns || children_cross_namespace_boundary(ctx, el.ns, &el.children))
}

pub(crate) fn child_namespace(el: &ElementNode<'_>) -> Namespace {
    match el.ns {
        Namespace::Svg if matches!(el.tag, "foreignObject" | "desc" | "title") => Namespace::Html,
        Namespace::MathMl
            if matches!(
                el.tag,
                "annotation-xml" | "mi" | "mo" | "mn" | "ms" | "mtext"
            ) =>
        {
            Namespace::Html
        }
        _ => el.ns,
    }
}

fn children_cross_namespace_boundary(
    ctx: &CodegenContext,
    ns: Namespace,
    children: &[TemplateChildNode<'_>],
) -> bool {
    children
        .iter()
        .any(|child| child_crosses_namespace_boundary(ctx, ns, child))
}

fn child_crosses_namespace_boundary(
    ctx: &CodegenContext,
    ns: Namespace,
    child: &TemplateChildNode<'_>,
) -> bool {
    match child {
        TemplateChildNode::Element(el) if !ctx.is_authored_call(el) => match el.tag_type {
            ElementType::Element => el.ns != ns,
            ElementType::Template => {
                ensure_sufficient_stack(|| children_cross_namespace_boundary(ctx, ns, &el.children))
            }
            _ => false,
        },
        TemplateChildNode::If(if_node) => if_node.branches.iter().any(|branch| {
            !branch.is_template_if
                && ensure_sufficient_stack(|| {
                    children_cross_namespace_boundary(ctx, ns, &branch.children)
                })
        }),
        TemplateChildNode::For(for_node) => ensure_sufficient_stack(|| {
            children_cross_namespace_boundary(ctx, ns, &for_node.children)
        }),
        _ => false,
    }
}

/// Generate root node (wrapped in block)
pub fn generate_root_node(ctx: &mut CodegenContext, node: &TemplateChildNode<'_>) {
    // The three specialized arms are the codegen descent's head node, entered
    // without passing through `generate_node`, so the P2-12a walk probe counts
    // the visit here; the fallthrough arm is counted by `generate_node` itself.
    match node {
        TemplateChildNode::Element(el) if !ctx.is_authored_call(el) => {
            crate::walk_probe::record_visit(crate::walk_probe::WalkStage::Codegen);
            super::block::generate_element_block(ctx, el)
        }
        TemplateChildNode::If(if_node) => {
            crate::walk_probe::record_visit(crate::walk_probe::WalkStage::Codegen);
            generate_if(ctx, if_node)
        }
        TemplateChildNode::For(for_node) => {
            crate::walk_probe::record_visit(crate::walk_probe::WalkStage::Codegen);
            generate_for(ctx, for_node)
        }
        _ => generate_node(ctx, node),
    }
}
