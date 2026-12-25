//! Own an inferred template ref only through authored script and template ASTs.
use crate::ide::IdeContext;
use oxc_allocator::Allocator;
use oxc_ast::{
    AstKind,
    ast::{Argument, Expression, VariableDeclarationKind},
};
use oxc_parser::Parser;
use oxc_semantic::{Semantic, SemanticBuilder};
use oxc_span::SourceType;
use vize_ast::{ElementType, ExpressionNode, PropNode, TemplateChildNode};
use vize_shared_lib::{String, ToCompactString};

pub(super) fn at_context(ctx: &IdeContext<'_>) -> bool {
    let Some(descriptor) = ctx.descriptor() else {
        return false;
    };
    let Some(script) = descriptor.script_setup.as_ref() else {
        return false;
    };
    let Some(template) = descriptor.template.as_ref() else {
        return false;
    };
    if !vize_ir_l1::container::lang::is_html_template(template.lang.as_deref())
        || template.attrs.keys().any(|name| name.as_ref() != "lang")
    {
        return false;
    }
    let Some(cursor) = ctx
        .offset
        .checked_sub(template.loc.start)
        .filter(|cursor| *cursor < template.content.len())
    else {
        return false;
    };
    let Some((name, refs)) = template_binding(&template.content, cursor) else {
        return false;
    };
    // Vue injects this event-handler parameter outside the expression AST.
    if name == "$event" {
        return false;
    }
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, &script.content, SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return false;
    }
    let semantic = SemanticBuilder::new()
        .with_build_nodes(true)
        .build(&parsed.program)
        .semantic;
    let Some(key) = inferred_key(&semantic, &name) else {
        return false;
    };
    let mut matching = refs.iter().filter(|(_, value, _)| value.as_str() == key);
    let Some((tag, _, component)) = matching.next() else {
        return false;
    };
    matching.next().is_none() && *component && vue_component(&semantic, tag)
}

fn inferred_key<'a>(semantic: &Semantic<'a>, name: &str) -> Option<&'a str> {
    let symbol = semantic
        .scoping()
        .get_binding(semantic.scoping().root_scope_id(), name.into())?;
    if !semantic.scoping().symbol_redeclarations(symbol).is_empty() {
        return None;
    }
    let node = semantic.symbol_declaration(symbol);
    let AstKind::VariableDeclarator(declaration) = node.kind() else {
        return None;
    };
    let AstKind::VariableDeclaration(variables) = semantic.nodes().parent_kind(node.id()) else {
        return None;
    };
    if variables.kind != VariableDeclarationKind::Const
        || !declaration.id.is_binding_identifier()
        || declaration.type_annotation.is_some()
    {
        return None;
    }
    let Some(Expression::CallExpression(call)) = &declaration.init else {
        return None;
    };
    if call.type_arguments.is_some() || call.arguments.len() != 1 {
        return None;
    }
    let Expression::Identifier(callee) = &call.callee else {
        return None;
    };
    let symbol = super::resolved(semantic, callee)?;
    if !semantic.scoping().symbol_redeclarations(symbol).is_empty() {
        return None;
    }
    let node = semantic.symbol_declaration(symbol);
    if !matches!(node.kind(), AstKind::ImportSpecifier(import) if import.imported.name().as_str() == "useTemplateRef" && !import.import_kind.is_type())
        || !matches!(semantic.nodes().parent_kind(node.id()), AstKind::ImportDeclaration(import) if !import.import_kind.is_type() && matches!(import.source.value.as_str(), "vue" | "@vue/runtime-core" | "@vue/runtime-dom"))
    {
        return None;
    }
    let Argument::StringLiteral(key) = call.arguments.first()? else {
        return None;
    };
    Some(key.value.as_str())
}

fn vue_component(semantic: &Semantic<'_>, name: &str) -> bool {
    // Canon resolves these tags to runtime built-ins before setup imports.
    if vize_semantic::builtins::is_runtime_builtin_component(name)
        || matches!(name, "Component" | "component")
    {
        return false;
    }
    let Some(symbol) = semantic
        .scoping()
        .get_binding(semantic.scoping().root_scope_id(), name.into())
    else {
        return false;
    };
    if !semantic.scoping().symbol_redeclarations(symbol).is_empty() {
        return false;
    }
    let node = semantic.symbol_declaration(symbol);
    matches!(node.kind(), AstKind::ImportDefaultSpecifier(_))
        && matches!(semantic.nodes().parent_kind(node.id()), AstKind::ImportDeclaration(import) if !import.import_kind.is_type() && import.source.value.ends_with(".vue"))
}

type Ref = (String, String, bool);

fn template_binding(source: &str, cursor: usize) -> Option<(String, Vec<Ref>)> {
    let allocator = vize_shared_lib::Allocator::new();
    let (root, errors) = vize_parser::parse(&allocator, source);
    if !errors.is_empty() {
        return None;
    }
    let mut pending: Vec<_> = root.children.iter().collect();
    let mut name = None;
    let mut refs = Vec::new();
    while let Some(child) = pending.pop() {
        match child {
            TemplateChildNode::Element(element) => {
                for prop in &element.props {
                    match prop {
                        PropNode::Attribute(attribute)
                            if attribute.name == "slot-scope"
                                || (element.tag == "template" && attribute.name == "scope") =>
                        {
                            return None;
                        }
                        PropNode::Attribute(attribute) if attribute.name == "ref" => {
                            let value = attribute.value.as_ref()?;
                            refs.push((
                                element.tag.to_compact_string(),
                                value.content.to_compact_string(),
                                element.tag_type == ElementType::Component,
                            ));
                        }
                        PropNode::Directive(directive) => {
                            // This bounded proof never guesses a composed template scope or ref key.
                            if matches!(directive.name, "for" | "slot" | "match" | "when" | "scope")
                                || (directive.name == "bind" && directive.arg.as_ref().is_none_or(|arg| !matches!(arg, ExpressionNode::Simple(arg) if arg.is_static && arg.content != "ref"))) { return None; }
                            if let Some(expression) = &directive.exp
                                && let Some(found) = expression_name(expression, cursor)
                                && name.replace(found).is_some()
                            {
                                return None;
                            }
                        }
                        _ => {}
                    }
                }
                pending.extend(element.children.iter());
            }
            TemplateChildNode::Interpolation(interpolation) => {
                if let Some(found) = expression_name(&interpolation.content, cursor)
                    && name.replace(found).is_some()
                {
                    return None;
                }
            }
            TemplateChildNode::Text(_) | TemplateChildNode::Comment(_) => {}
            _ => return None,
        }
    }
    Some((name?, refs))
}

fn expression_name(expression: &ExpressionNode<'_>, cursor: usize) -> Option<String> {
    let ExpressionNode::Simple(expression) = expression else {
        return None;
    };
    let offset = cursor
        .checked_sub(expression.loc.span.start as usize)
        .filter(|offset| *offset < expression.content.len())?;
    let allocator = Allocator::default();
    let parsed = Parser::new(&allocator, expression.content, SourceType::ts()).parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return None;
    }
    let semantic = SemanticBuilder::new()
        .with_build_nodes(true)
        .build(&parsed.program)
        .semantic;
    semantic.nodes().iter().find_map(|node| match node.kind() {
        AstKind::IdentifierReference(reference)
            if (reference.span.start as usize..reference.span.end as usize).contains(&offset)
                && super::resolved(&semantic, reference).is_none() =>
        {
            Some(reference.name.as_str().to_compact_string())
        }
        _ => None,
    })
}

#[cfg(test)]
mod tests;
