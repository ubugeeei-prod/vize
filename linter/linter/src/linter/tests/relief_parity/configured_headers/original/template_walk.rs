//! Original 65a configured-rule depth walk, without the unused quoted helper.

use vize_relief::{ElementNode, TemplateChildNode};

pub(super) fn walk(
    children: &[TemplateChildNode<'_>],
    depth: u32,
    on_element: &mut impl FnMut(&ElementNode<'_>, u32),
) {
    for child in children {
        match child {
            TemplateChildNode::Element(element) => {
                on_element(element, depth);
                walk(&element.children, depth + 1, on_element);
            }
            TemplateChildNode::If(node) => {
                for branch in &node.branches {
                    walk(&branch.children, depth, on_element);
                }
            }
            TemplateChildNode::For(node) => walk(&node.children, depth, on_element),
            _ => {}
        }
    }
}
