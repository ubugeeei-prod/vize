//! Client template side-effect elements are diagnosed and omitted before lowering.

use vize_atelier_core::{CompilerError, ElementType, ErrorCode, TemplateChildNode};
use vize_carton::{Vec, ensure_sufficient_stack};

pub(super) fn remove<'a>(
    children: &mut Vec<'a, TemplateChildNode<'a>>,
) -> std::vec::Vec<CompilerError> {
    let mut diagnostics = std::vec::Vec::new();
    visit(children, &mut diagnostics);
    diagnostics
}

fn visit<'a>(
    children: &mut Vec<'a, TemplateChildNode<'a>>,
    diagnostics: &mut std::vec::Vec<CompilerError>,
) {
    ensure_sufficient_stack(|| {
        let mut index = 0;
        while let Some(child) = children.get_mut(index) {
            match child {
                TemplateChildNode::Element(element)
                    if element.tag_type == ElementType::Element
                        && matches!(element.tag, "script" | "style") =>
                {
                    diagnostics.push(CompilerError::new(
                        ErrorCode::IgnoredSideEffectTag,
                        Some(element.loc.clone()),
                    ));
                    children.remove(index);
                    continue;
                }
                TemplateChildNode::Element(element) => visit(&mut element.children, diagnostics),
                TemplateChildNode::If(node) => {
                    for branch in &mut node.branches {
                        visit(&mut branch.children, diagnostics);
                    }
                }
                TemplateChildNode::IfBranch(branch) => visit(&mut branch.children, diagnostics),
                TemplateChildNode::For(node) => visit(&mut node.children, diagnostics),
                _ => {}
            }
            index += 1;
        }
    });
}
