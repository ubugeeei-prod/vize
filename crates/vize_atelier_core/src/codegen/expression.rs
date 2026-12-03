//! Expression generation functions.
//!
//! Generates code for simple expressions, compound expressions, and event
//! handlers, including TypeScript stripping, identifier prefixing, and
//! comment conversion.

mod comment_rewrite;
mod generate;
pub(crate) mod helpers;
mod prefix_bindings;
pub(crate) mod prefix_context;
mod prefix_visitor;
pub(crate) mod scope_prefix;

use crate::{
    CompoundExpressionChild, CompoundExpressionNode, ExpressionNode, SimpleExpressionNode,
};

use super::{context::CodegenContext, helpers::escape_js_string};

pub use comment_rewrite::convert_line_comments_to_block;
pub use generate::generate_event_handler;
pub(crate) use generate::is_member_handler;
use scope_prefix::{contains_slot_param_scope_prefix, strip_scope_prefixes_for_slot_params};
use vize_l0::ToCompactString;
use vize_l0::{Span, String, ensure_sufficient_stack};

/// Generate expression node (simple or compound).
pub fn generate_expression(ctx: &mut CodegenContext, expr: &ExpressionNode<'_>) {
    match expr {
        ExpressionNode::Simple(exp) => {
            generate_simple_expression(ctx, exp);
        }
        ExpressionNode::Compound(comp) => {
            generate_compound_expression(ctx, comp);
        }
    }
}

/// Generate a compound expression used directly in child position.
pub fn generate_compound_expression(
    ctx: &mut CodegenContext,
    compound: &CompoundExpressionNode<'_>,
) {
    let grouped = compound.is_jsx_child_value && compound.jsx_child_needs_grouping;
    let mut source_cursor = verified_element_gaps(ctx, compound);
    if grouped {
        ctx.push("(");
    }
    for child in compound.children.iter() {
        match child {
            CompoundExpressionChild::Simple(exp) => {
                generate_simple_expression(ctx, exp);
            }
            CompoundExpressionChild::String(s) => {
                if let Some((start, end)) = source_cursor.and_then(|start| {
                    start
                        .checked_add(u32::try_from(s.len()).ok()?)
                        .map(|end| (start, end))
                }) {
                    ctx.push_linked(s, Span::new(start, end));
                    source_cursor = Some(end);
                } else {
                    source_cursor = None;
                    ctx.push(s);
                }
            }
            CompoundExpressionChild::Symbol(helper) => {
                ctx.push(ctx.helper(*helper));
            }
            CompoundExpressionChild::Element(element) => {
                generate_compound_element(ctx, element);
                if source_cursor.is_some() {
                    source_cursor = Some(element.loc.span.end);
                }
            }
            CompoundExpressionChild::Compound(_)
            | CompoundExpressionChild::Interpolation(_)
            | CompoundExpressionChild::Text(_) => {}
        }
    }
    if grouped {
        ctx.push(")");
    }
}

/// Link only a new rendered-element compound whose literal gaps and element
/// geometry describe one contiguous current source range. This is a byte/span
/// check, not source-kind inference or an original-owner certificate.
fn verified_element_gaps(
    ctx: &CodegenContext,
    compound: &CompoundExpressionNode<'_>,
) -> Option<u32> {
    if !ctx.options.source_map
        || !matches!(
            compound.children.as_slice(),
            [
                CompoundExpressionChild::String(_),
                CompoundExpressionChild::Element(_),
                CompoundExpressionChild::String(_),
            ]
        )
    {
        return None;
    }
    let span = compound.loc.span;
    let mut cursor = span.start;
    for part in &compound.children {
        match part {
            CompoundExpressionChild::String(text) => {
                let end = cursor.checked_add(u32::try_from(text.len()).ok()?)?;
                if end > span.end
                    || ctx.source.as_str().get(cursor as usize..end as usize)? != *text
                {
                    return None;
                }
                cursor = end;
            }
            CompoundExpressionChild::Element(element) => {
                let child = element.loc.span;
                if child.start != cursor || child.end <= child.start || child.end > span.end {
                    return None;
                }
                ctx.source
                    .as_str()
                    .get(child.start as usize..child.end as usize)?;
                cursor = child.end;
            }
            _ => return None,
        }
    }
    (cursor == span.end).then_some(span.start)
}

/// An embedded element is one VNode expression, never a render-function root.
pub(crate) fn generate_compound_element(
    ctx: &mut CodegenContext,
    element: &crate::ElementNode<'_>,
) {
    ensure_sufficient_stack(|| super::element::generate_element(ctx, element));
}

/// Generate simple expression with static string escaping, TypeScript stripping,
/// comment conversion, and slot parameter handling.
pub fn generate_simple_expression(ctx: &mut CodegenContext, exp: &SimpleExpressionNode<'_>) {
    if exp.is_static {
        ctx.push("\"");
        ctx.push(&escape_js_string(exp.content));
        ctx.push("\"");
    } else {
        // Strip TypeScript if needed
        let mut content: String = if ctx.options.is_ts && exp.content.contains(" as ") {
            crate::steps::strip_typescript_from_expression(exp.content)
        } else {
            exp.content.to_compact_string()
        };

        // Convert // line comments to /* */ block comments.
        // Template parsers may normalize newlines in attribute values to spaces,
        // which causes // comments to eat subsequent code on the same line.
        if content.contains("//") {
            content = convert_line_comments_to_block(&content);
        }

        // Replace generated scope prefixes when X is a known slot/v-for parameter.
        // This handles destructured variables that the transform phase
        // incorrectly prefixed because it didn't know the scope.
        if ctx.has_slot_params() && contains_slot_param_scope_prefix(&content) {
            content = strip_scope_prefixes_for_slot_params(ctx, &content);
        }
        // Span-carrying emission: the expression and every identifier the
        // rewrite scoped map back to their authored bytes (a debugger steps
        // from generated `_ctx.foo` to template `foo`). This is the chokepoint
        // ordinary dynamic expressions flow through; no-op without maps.
        ctx.push_expression(&content, exp.loc.span);
    }
}

#[cfg(test)]
mod compound_element_tests;
