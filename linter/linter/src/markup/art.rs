//! Script reads carried by Musea variant interaction functions.

use vize_ast::{ExpressionNode, PropNode, RootNode, TemplateChildNode};
use vize_semantic::drawer::extract_identifiers_oxc;
use vize_shared_lib::{CompactString, FxHashSet};

pub(crate) fn variant_play_reads(root: &RootNode<'_>) -> FxHashSet<CompactString> {
    let mut reads = FxHashSet::default();
    visit(&root.children, root.source, &mut reads);
    reads
}

fn visit(children: &[TemplateChildNode<'_>], source: &str, reads: &mut FxHashSet<CompactString>) {
    for child in children {
        let TemplateChildNode::Element(element) = child else {
            continue;
        };
        if element.tag != "variant" {
            visit(&element.children, source, reads);
            continue;
        }
        for prop in &element.props {
            let PropNode::Directive(directive) = prop else {
                continue;
            };
            if directive.name != "bind"
                || !matches!(directive.arg.as_ref(), Some(ExpressionNode::Simple(name)) if name.is_static && name.content == "play")
            {
                continue;
            }
            if let Some(expression) = &directive.exp {
                let text = match expression {
                    ExpressionNode::Simple(simple) => simple.content,
                    ExpressionNode::Compound(compound) => compound.loc.span.slice(source),
                };
                reads.extend(extract_identifiers_oxc(text));
            }
        }
    }
}
