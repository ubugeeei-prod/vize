//! Independent static template-ref reads over a freshly parsed template.

use oxc_ast::AstKind;
use oxc_ast::ast::{Expression, IdentifierReference};
use oxc_semantic::Semantic;
use std::collections::BTreeSet;
use vize_carton::{Allocator, CompactString};
use vize_relief::{ExpressionNode, PropNode, TemplateChildNode};

/// Whether a setup declaration is `name = useTemplateRef(...)`, through
/// parentheses and TypeScript wrappers, with the callee resolved through the
/// script's own bindings: an import of `useTemplateRef` from a Vue module
/// under any local name, or the unbound auto-imported global. A local
/// declaration spelled `useTemplateRef` (`const useTemplateRef = ref`) or an
/// import from another module is not Vue's API.
pub(super) fn is_template_ref_handle(semantic: &Semantic<'_>, declaration: AstKind<'_>) -> bool {
    let AstKind::VariableDeclarator(declarator) = declaration else {
        return false;
    };
    if !declarator.id.is_binding_identifier() {
        return false;
    }
    let mut init = declarator.init.as_ref();
    while let Some(expression) = init {
        init = match expression {
            Expression::ParenthesizedExpression(inner) => Some(&inner.expression),
            Expression::TSAsExpression(inner) => Some(&inner.expression),
            Expression::TSSatisfiesExpression(inner) => Some(&inner.expression),
            Expression::TSNonNullExpression(inner) => Some(&inner.expression),
            Expression::CallExpression(call) => {
                let Expression::Identifier(callee) = &call.callee else {
                    return false;
                };
                return names_vue_template_ref(semantic, callee);
            }
            _ => None,
        };
    }
    false
}

fn names_vue_template_ref(semantic: &Semantic<'_>, callee: &IdentifierReference<'_>) -> bool {
    let scoping = semantic.scoping();
    let Some(symbol) = callee
        .reference_id
        .get()
        .and_then(|reference| scoping.get_reference(reference).symbol_id())
    else {
        return callee.name == "useTemplateRef";
    };
    let declaration = semantic.symbol_declaration(symbol);
    matches!(declaration.kind(), AstKind::ImportSpecifier(specifier)
        if crate::js_str::export_name_str(&specifier.imported) == "useTemplateRef")
        && matches!(semantic.nodes().parent_kind(declaration.id()),
        AstKind::ImportDeclaration(import) if matches!(
            import.source.value.as_str(),
            Some("vue" | "#imports" | "@vue/runtime-core" | "@vue/runtime-dom")
        ))
}

pub(super) fn evaluate(source: &str) -> BTreeSet<CompactString> {
    let allocator = Allocator::default();
    let (root, _) = vize_armature::Parser::new(&allocator, source).parse();
    let mut reads = BTreeSet::new();
    visit(&root.children, &mut reads);
    reads
}

fn visit(children: &[TemplateChildNode<'_>], reads: &mut BTreeSet<CompactString>) {
    for node in children {
        match node {
            TemplateChildNode::Element(element) => {
                for prop in &element.props {
                    match prop {
                        PropNode::Attribute(attr) if attr.name == "ref" => {
                            if let Some(value) = &attr.value {
                                reads.insert(CompactString::new(value.content));
                            }
                        }
                        PropNode::Directive(dir)
                            if dir.name == "bind"
                                && matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.content == "ref") =>
                        {
                            if let Some(ExpressionNode::Simple(exp)) = &dir.exp
                                && let Some(js) = exp.js_ast.and_then(|js| js.as_expression())
                                && let oxc_ast::ast::Expression::StringLiteral(value) = js.ast
                            {
                                reads.insert(crate::js_str::string_literal_value(value));
                            }
                        }
                        _ => {}
                    }
                }
                visit(&element.children, reads);
            }
            TemplateChildNode::If(node) => {
                for branch in &node.branches {
                    visit(&branch.children, reads);
                }
            }
            TemplateChildNode::IfBranch(node) => visit(&node.children, reads),
            TemplateChildNode::For(node) => visit(&node.children, reads),
            _ => {}
        }
    }
}
