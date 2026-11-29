//! Template string construction, escaping, and template-ref extraction.

use super::{
    BlockIRNode, Box, ElementNode, ElementType, ExpressionNode, OperationNode, PropNode,
    SetTemplateRefIRNode, SimpleExpressionNode, String, TemplateChildNode, TransformContext,
};
use vize_atelier_core::codegen::document::EmitDocument;
use vize_carton::Span;
use vize_carton::ensure_sufficient_stack;

mod attributes;
pub(in crate::lower) use attributes::RootAttributes;
mod writer;
use writer::{LeadingNewlineWriter, TemplateWriter};

/// Generate an element template from its already-classified root key scope.
#[inline(always)]
pub(in crate::lower) fn generate_element_template(
    root: RootAttributes<'_, '_>,
    scope_id: Option<&str>,
    source: &str,
    split: bool,
) -> String {
    let mut template = String::default();
    write_root(&mut template, root, scope_id, source, split);
    template
}

/// [`generate_element_template`] linking the tag names, static attributes and
/// text it copies to their authored ranges (Davinci P3-9); identical bytes.
pub(in crate::lower) fn generate_element_template_spanned(
    root: RootAttributes<'_, '_>,
    scope_id: Option<&str>,
    source: &str,
    split: bool,
) -> EmitDocument {
    let mut template = EmitDocument::default();
    write_root(&mut template, root, scope_id, source, split);
    template
}

#[inline(always)]
fn write_root(
    template: &mut impl TemplateWriter,
    root: RootAttributes<'_, '_>,
    scope_id: Option<&str>,
    source: &str,
    split: bool,
) {
    if split {
        return write_split_root(template, root, scope_id, source);
    }
    let el = root.owner();
    let non_reactive = root.non_reactive();
    write_element_template::<false>(template, el, scope_id, source, non_reactive, Some(root));
}

#[cold]
#[inline(never)]
fn write_split_root(
    template: &mut impl TemplateWriter,
    root: RootAttributes<'_, '_>,
    scope_id: Option<&str>,
    source: &str,
) {
    let el = root.owner();
    let non_reactive = root.non_reactive();
    write_element_template::<true>(template, el, scope_id, source, non_reactive, Some(root));
}

/// `SPLIT`: leave each child `el` cannot hold to its own template (see
/// [`crate::nesting`]); the ordinary lowering never meets one.
fn write_element_template<const SPLIT: bool>(
    template: &mut impl TemplateWriter,
    el: &ElementNode<'_>,
    scope_id: Option<&str>,
    source: &str,
    non_reactive: bool,
    root: Option<RootAttributes<'_, '_>>,
) {
    // Root facts came from its actual lowering walk. Recursion still owns
    // each child's once/memo derivation and never broadens the lower's context.
    let mut non_reactive = non_reactive;
    template.push_str("<");
    let tag_start = el.loc.span.start + 1;
    template.push_linked(
        el.tag,
        Span::new(tag_start, tag_start + el.tag.len() as u32),
    );
    if let Some(scope_id) = scope_id {
        template.push_str(" ");
        template.push_str(scope_id);
    }

    if !el.props.is_empty() {
        attributes::write_attributes(template, el, source, &mut non_reactive, root);
    }

    if is_void_element(el.tag) {
        template.push_str(">");
    } else if el.is_self_closing {
        template.push_str("></");
        template.push_str(el.tag);
        template.push_str(">");
    } else {
        template.push_str(">");

        // Recursively add template-backed children. `<template>` is a
        // transparent wrapper in Vapor just as it is in the main element
        // dispatcher, so its children contribute directly to the enclosing
        // element's static template instead of producing a component lookup.
        let placeholders =
            super::insertion::block_placeholders::<SPLIT>(Some(el), &el.children, non_reactive);
        let mut placeholders = placeholders.into_iter();
        if el.ns == vize_atelier_core::Namespace::Html && matches!(el.tag, "pre" | "textarea") {
            let mut children = LeadingNewlineWriter {
                sink: template,
                first: true,
            };
            append_child_templates::<SPLIT>(
                &mut children,
                Some(el),
                &el.children,
                scope_id,
                source,
                non_reactive,
                &mut placeholders,
            );
        } else {
            append_child_templates::<SPLIT>(
                template,
                Some(el),
                &el.children,
                scope_id,
                source,
                non_reactive,
                &mut placeholders,
            );
        }

        template.push_str("</");
        template.push_str(el.tag);
        template.push_str(">");
    }
}

/// `parent` is the element that owns `children` directly, `None` for the
/// children of a transparent `<template>`, which accepts any nesting.
fn append_child_templates<const SPLIT: bool>(
    template: &mut impl TemplateWriter,
    parent: Option<&ElementNode<'_>>,
    children: &[TemplateChildNode<'_>],
    scope_id: Option<&str>,
    source: &str,
    non_reactive: bool,
    placeholders: &mut std::vec::IntoIter<bool>,
) {
    for child in children {
        match child {
            TemplateChildNode::Text(text) => {
                push_escaped(template, text.content, text.loc.span);
            }
            TemplateChildNode::Interpolation(_) => {
                template.push_str(" ");
            }
            TemplateChildNode::Element(child_el) if child_el.tag_type == ElementType::Template => {
                ensure_sufficient_stack(|| {
                    append_child_templates::<SPLIT>(
                        template,
                        None,
                        &child_el.children,
                        scope_id,
                        source,
                        super::super::key::is_non_reactive(child_el, non_reactive),
                        placeholders,
                    )
                });
            }
            TemplateChildNode::Element(child_el)
                if is_template_backed_element(child_el, non_reactive)
                    && !(SPLIT
                        && parent.is_some_and(|parent| is_split_child(parent, child_el))) =>
            {
                ensure_sufficient_stack(|| {
                    write_element_template::<SPLIT>(
                        template,
                        child_el,
                        scope_id,
                        source,
                        non_reactive,
                        None,
                    )
                });
            }
            // Only a block followed by template-rendered siblings keeps its
            // insertion placeholder (see `insertion::block_placeholders`).
            TemplateChildNode::Element(_)
            | TemplateChildNode::If(_)
            | TemplateChildNode::For(_)
                if placeholders.next().unwrap_or(true) =>
            {
                template.push_str("<!---->");
            }
            _ => {}
        }
    }
}

/// Push `text` with HTML special characters escaped. Most text has none, so
/// it is copied whole instead of rebuilt one char at a time.
fn push_escaped(template: &mut impl TemplateWriter, text: &str, authored: Span) {
    if text
        .bytes()
        .any(|byte| matches!(byte, b'&' | b'<' | b'>' | b'"' | b'\''))
    {
        template.push_linked(&escape_html_text(text), authored);
    } else {
        template.push_linked(text, authored);
    }
}

/// Escape HTML special characters in text content (vuejs/core #14310)
pub(crate) fn escape_html_text(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => result.push_str("&amp;"),
            '<' => result.push_str("&lt;"),
            '>' => result.push_str("&gt;"),
            '"' => result.push_str("&quot;"),
            '\'' => result.push_str("&#39;"),
            _ => result.push(c),
        }
    }
    result
}

/// Check if an element is static (no dynamic directives). Under `SPLIT` a
/// child that leaves its parent's template string also needs runtime work.
pub(in crate::lower) fn is_static<const SPLIT: bool>(el: &ElementNode<'_>) -> bool {
    if !matches!(el.tag_type, ElementType::Element) {
        return false;
    }

    // Template refs require runtime child lookup even when the rest of the
    // subtree is static, so they must not be folded into a purely static path.
    for prop in el.props.iter() {
        match prop {
            PropNode::Directive(_) => return false,
            PropNode::Attribute(attr) if matches!(attr.name, "ref" | "ref_for" | "ref_key") => {
                return false;
            }
            _ => {}
        }
    }

    for child in el.children.iter() {
        match child {
            TemplateChildNode::Interpolation(_) => return false,
            TemplateChildNode::Element(child_el) => {
                if SPLIT && is_split_child(el, child_el)
                    || !ensure_sufficient_stack(|| is_static::<SPLIT>(child_el))
                {
                    return false;
                }
            }
            TemplateChildNode::If(_) | TemplateChildNode::For(_) => return false,
            _ => {}
        }
    }

    true
}

/// A native element child its native parent's template string cannot hold
/// (see [`crate::nesting`]): it gets a template of its own and is inserted.
#[inline]
pub(in crate::lower) fn is_split_child(parent: &ElementNode<'_>, child: &ElementNode<'_>) -> bool {
    parent.tag_type == ElementType::Element
        && child.tag_type == ElementType::Element
        && !crate::nesting::is_valid_html_nesting(parent.tag, child.tag)
}

pub(super) fn is_template_backed_element(el: &ElementNode<'_>, non_reactive: bool) -> bool {
    matches!(el.tag_type, ElementType::Element)
        && super::super::key::value(el, non_reactive).is_none()
}

pub(super) fn transform_template_ref<'a>(
    ctx: &mut TransformContext<'a>,
    el: &ElementNode<'a>,
    element_id: usize,
    block: &mut BlockIRNode<'a>,
) {
    let Some(value) = extract_template_ref_value(ctx, el) else {
        return;
    };

    if !value.is_static {
        push_bound_template_ref(ctx, el, element_id, block, value);
        return;
    }

    block
        .operation
        .push(OperationNode::SetTemplateRef(SetTemplateRefIRNode {
            element: element_id,
            value,
            ref_for: ctx.for_depth > 0 || has_static_ref_for(el),
        }));
}

/// A `:ref` binding. One that can change value (`:ref="on ? 'a' : 'b'"`, a
/// function ref replaced at runtime) is set inside a render effect, so the
/// runtime setter moves it from the old key to the new one, as Vue's
/// `transformTemplateRef` registers it. A literal one is set once.
#[inline(never)]
fn push_bound_template_ref<'a>(
    ctx: &mut TransformContext<'a>,
    el: &ElementNode<'a>,
    element_id: usize,
    block: &mut BlockIRNode<'a>,
    value: Box<'a, SimpleExpressionNode<'a>>,
) {
    let constant = is_constant_ref(value.content);
    let operation = OperationNode::SetTemplateRef(SetTemplateRefIRNode {
        element: element_id,
        value,
        ref_for: ctx.for_depth > 0 || has_static_ref_for(el),
    });
    if constant {
        block.operation.push(operation);
    } else {
        ctx.push_dynamic_operation(block, operation);
    }
}

/// `@vue/compiler-vapor`'s `isConstantExpression` for a ref value: a literal
/// whose value cannot change between renders.
fn is_constant_ref(content: &str) -> bool {
    let text = content.trim();
    if matches!(text, "true" | "false" | "null" | "undefined" | "this") {
        return true;
    }
    match text.as_bytes() {
        [b'0'..=b'9' | b'.' | b'-' | b'+', ..] => text.parse::<f64>().is_ok(),
        [quote @ (b'"' | b'\'' | b'`'), body @ .., last] if last == quote => {
            !body.contains(quote)
                && !body.contains(&b'\\')
                && !(*quote == b'`' && body.contains(&b'$'))
        }
        _ => false,
    }
}

fn extract_template_ref_value<'a>(
    ctx: &mut TransformContext<'a>,
    el: &ElementNode<'a>,
) -> Option<Box<'a, SimpleExpressionNode<'a>>> {
    for prop in el.props.iter() {
        match prop {
            PropNode::Attribute(attr) if attr.name == "ref" => {
                let value = attr.value.as_ref()?;
                let node = SimpleExpressionNode::new(value.content, true, value.loc.clone());
                return Some(Box::new_in(node, &ctx.allocator));
            }
            PropNode::Directive(dir) => {
                let Some(ExpressionNode::Simple(arg)) = dir.arg.as_ref() else {
                    continue;
                };
                // The argument's length rejects nearly every binding first.
                if arg.content != "ref" || !arg.is_static || dir.name != "bind" {
                    continue;
                }

                let Some(ExpressionNode::Simple(exp)) = dir.exp.as_ref() else {
                    continue;
                };
                let node = SimpleExpressionNode::from_node(exp);
                return Some(Box::new_in(node, &ctx.allocator));
            }
            _ => {}
        }
    }

    None
}

/// `ref_for` written as an attribute, or as the constant-true binding JSX
/// lowers a bare `ref_for` to.
#[inline(always)]
fn has_static_ref_for(el: &ElementNode<'_>) -> bool {
    el.props.iter().any(|prop| match prop {
        PropNode::Attribute(attr) => attr.name == "ref_for",
        PropNode::Directive(dir) => {
            dir.name == "bind"
                && matches!(
                    dir.arg.as_ref(),
                    Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == "ref_for"
                )
                && matches!(
                    dir.exp.as_ref(),
                    Some(ExpressionNode::Simple(exp)) if exp.content.trim() == "true"
                )
        }
    })
}

/// Reserved attributes (`@vue/compiler-vapor`'s `isReservedProp`): they
/// configure the runtime and never render as DOM attributes.
pub(in crate::lower) fn is_runtime_only_attr(name: &str) -> bool {
    matches!(name, "key" | "ref" | "ref_for" | "ref_key")
}

/// Check if an element is a void (self-closing) HTML element
fn is_void_element(tag: &str) -> bool {
    matches!(
        tag,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

#[cfg(test)]
mod facts_tests;
