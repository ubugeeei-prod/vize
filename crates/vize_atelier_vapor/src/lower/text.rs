//! Text and interpolation transformation.
//!
//! Handles `TextNode`, `InterpolationNode`, and mixed text/interpolation children.

use vize_carton::{Box, Vec, ensure_sufficient_stack};

use crate::ir::{BlockIRNode, ChildRefIRNode, OperationNode, SetJsxChildrenIRNode, SetTextIRNode};
use vize_atelier_core::{
    ElementType, ExpressionNode, InterpolationNode, SimpleExpressionNode, SourceLocation,
    TemplateChildNode, TextNode,
};

use super::context::TransformContext;

/// Transform text node
pub(crate) fn transform_text<'a>(
    ctx: &mut TransformContext<'a>,
    text: &TextNode<'a>,
    block: &mut BlockIRNode<'a>,
) {
    let element_id = ctx.next_id();
    if text.content.starts_with('<') {
        // The runtime's `template()` creates a text node only from a string
        // that does not open with `<`; any other string is parsed as markup.
        // Text that opens with `<` is therefore written into a placeholder
        // text node, as upstream's `materializeLiteralTextNode` does.
        ctx.add_template(element_id, vize_carton::String::from(" "));
        ctx.standalone_text_elements.insert(element_id);
        let mut values = Vec::new_in(&ctx.allocator);
        let exp = SimpleExpressionNode::new(text.content, true, text.loc.clone());
        values.push(Box::new_in(exp, &ctx.allocator));
        // The value never changes, so the write needs no render effect.
        block.operation.push(OperationNode::SetText(SetTextIRNode {
            element: element_id,
            is_element: false,
            values,
        }));
        block.returns.push(element_id);
        return;
    }
    let template = ctx.text_template(text);
    ctx.add_template(element_id, template);
    block.returns.push(element_id);
}

/// Transform interpolation node (standalone, not inside element)
pub(crate) fn transform_interpolation<'a>(
    ctx: &mut TransformContext<'a>,
    interp: &InterpolationNode<'a>,
    block: &mut BlockIRNode<'a>,
) {
    let element_id = ctx.next_id();

    // Register a space placeholder template for standalone interpolations
    // (when not inside a parent element that already provides the template)
    ctx.add_template(element_id, vize_carton::String::from(" "));
    ctx.standalone_text_elements.insert(element_id);

    // Create SetText operation
    let values = match &interp.content {
        ExpressionNode::Simple(simple) => {
            let mut v = Vec::new_in(&ctx.allocator);
            let exp = SimpleExpressionNode::from_node(simple);
            v.push(Box::new_in(exp, &ctx.allocator));
            v
        }
        _ => Vec::new_in(&ctx.allocator),
    };

    let set_text = SetTextIRNode {
        element: element_id,
        is_element: false,
        values,
    };

    push_block_text(ctx, set_text, block);
}

/// Write a block's own text run and return it: JSX values as the nodes they
/// render, template interpolations as display text.
pub(super) fn push_block_text<'a>(
    ctx: &mut TransformContext<'a>,
    text: SetTextIRNode<'a>,
    block: &mut BlockIRNode<'a>,
) {
    block.returns.push(text.element);
    let nodes = ctx.jsx_children
        && !text.values.iter().all(|value| {
            value.is_static
                || Some(value.content) == ctx.jsx_text_alias
                || is_text_literal(value.content)
        });
    if nodes {
        block
            .operation
            .push(OperationNode::SetJsxChildren(SetJsxChildrenIRNode {
                text,
                once: ctx.is_non_reactive(),
                returned: true,
            }));
    } else {
        ctx.push_dynamic_operation(block, OperationNode::SetText(text));
    }
}

/// A literal that renders the same as display text and as a JSX child.
fn is_text_literal(content: &str) -> bool {
    match content.as_bytes() {
        b"null" | b"undefined" => true,
        [quote @ (b'"' | b'\''), inner @ .., end] => {
            quote == end && !inner.iter().any(|byte| byte == quote)
        }
        digits => !digits.is_empty() && digits.iter().all(u8::is_ascii_digit),
    }
}

/// Transform text children (combined text and interpolations)
pub(crate) fn transform_text_children<'a>(
    ctx: &mut TransformContext<'a>,
    children: &[TemplateChildNode<'a>],
    parent_element_id: usize,
    block: &mut BlockIRNode<'a>,
) {
    let mut values = Vec::new_in(&ctx.allocator);
    let mut has_interpolation = false;
    let mut run_index = None;
    let mut rendered_index = 0usize;
    collect_text_runs(
        ctx,
        children,
        parent_element_id,
        block,
        &mut values,
        &mut has_interpolation,
        &mut run_index,
        &mut rendered_index,
    );
    if run_index.is_some() {
        flush_text_run(
            ctx,
            parent_element_id,
            block,
            &mut values,
            &mut has_interpolation,
            &mut run_index,
        );
    }
}

#[expect(clippy::too_many_arguments, reason = "the run's accumulators recurse")]
fn collect_text_runs<'a>(
    ctx: &mut TransformContext<'a>,
    children: &[TemplateChildNode<'a>],
    parent_element_id: usize,
    block: &mut BlockIRNode<'a>,
    values: &mut Vec<'a, Box<'a, SimpleExpressionNode<'a>>>,
    has_interpolation: &mut bool,
    run_index: &mut Option<usize>,
    rendered_index: &mut usize,
) {
    for child in vize_atelier_core::walk_probe::vapor_children(children) {
        match child {
            TemplateChildNode::Text(text) => {
                begin_text_run(run_index, rendered_index);
                let loc = if ctx.structural_slot_spans {
                    text.loc.clone()
                } else {
                    SourceLocation::STUB
                };
                let exp = SimpleExpressionNode::new(text.content, true, loc);
                push_value(ctx, values, exp, children.len(), *run_index);
            }
            TemplateChildNode::Interpolation(interp) => {
                begin_text_run(run_index, rendered_index);
                // Dynamic interpolation
                if let ExpressionNode::Simple(simple) = &interp.content {
                    let exp = SimpleExpressionNode::from_node(simple);
                    push_value(ctx, values, exp, children.len(), *run_index);
                    *has_interpolation = true;
                }
            }
            TemplateChildNode::Element(template) if template.tag_type == ElementType::Template => {
                ensure_sufficient_stack(|| {
                    collect_text_runs(
                        ctx,
                        &template.children,
                        parent_element_id,
                        block,
                        values,
                        has_interpolation,
                        run_index,
                        rendered_index,
                    );
                });
            }
            TemplateChildNode::Element(_)
            | TemplateChildNode::If(_)
            | TemplateChildNode::For(_) => {
                if run_index.is_some() {
                    flush_text_run(
                        ctx,
                        parent_element_id,
                        block,
                        values,
                        has_interpolation,
                        run_index,
                    );
                }
                *rendered_index += 1;
            }
            _ => {}
        }
    }
}

/// Adds a value to the run. Each of the `siblings` adds at most one. A few fit
/// the first growth step; for more, a run that opens the element allocates for
/// all at its first value. Later runs start small: reserving for all siblings
/// in each would retain memory quadratic in their number.
#[inline(always)]
fn push_value<'a>(
    ctx: &TransformContext<'a>,
    values: &mut Vec<'a, Box<'a, SimpleExpressionNode<'a>>>,
    value: SimpleExpressionNode<'a>,
    siblings: usize,
    run_index: Option<usize>,
) {
    if siblings > 4 && values.capacity() == 0 {
        let capacity = if run_index == Some(0) {
            siblings
        } else {
            siblings.min(8)
        };
        *values = Vec::with_capacity_in(capacity, &ctx.allocator);
    }
    values.push(Box::new_in(value, &ctx.allocator));
}

fn begin_text_run(run_index: &mut Option<usize>, rendered_index: &mut usize) {
    if run_index.is_none() {
        *run_index = Some(*rendered_index);
        *rendered_index += 1;
    }
}

fn flush_text_run<'a>(
    ctx: &mut TransformContext<'a>,
    parent_element_id: usize,
    block: &mut BlockIRNode<'a>,
    values: &mut Vec<'a, Box<'a, SimpleExpressionNode<'a>>>,
    has_interpolation: &mut bool,
    run_index: &mut Option<usize>,
) {
    let Some(offset) = run_index.take() else {
        return;
    };
    if *has_interpolation {
        let text_id = if offset == 0 {
            parent_element_id
        } else {
            let text_id = ctx.next_id();
            block
                .operation
                .push(OperationNode::ChildRef(ChildRefIRNode {
                    child_id: text_id,
                    parent_id: parent_element_id,
                    offset,
                }));
            ctx.standalone_text_elements.insert(text_id);
            text_id
        };
        let run_values = std::mem::replace(values, Vec::new_in(&ctx.allocator));
        let text = SetTextIRNode {
            element: text_id,
            is_element: false,
            values: run_values,
        };
        if ctx.jsx_children {
            // The child owner creates its own effect exactly once. Nesting it
            // inside a shared attribute effect would register duplicate owners.
            block
                .operation
                .push(OperationNode::SetJsxChildren(SetJsxChildrenIRNode {
                    text,
                    once: ctx.is_non_reactive(),
                    returned: false,
                }));
        } else {
            ctx.push_dynamic_operation(block, OperationNode::SetText(text));
        }
    } else {
        values.clear();
    }
    *has_interpolation = false;
}
