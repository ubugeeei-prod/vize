//! Prove the selected binding's instance type from authored AST identities.
use crate::ide::IdeContext;
use oxc_allocator::Allocator;
use oxc_ast::{
    AstKind,
    ast::{Expression, IdentifierReference, TSType, TSTypeName, TSTypeQueryExprName},
};
use oxc_parser::Parser;
use oxc_semantic::{Semantic, SemanticBuilder};
use oxc_span::SourceType;

mod inferred_template;

pub(in crate::ide::hover) fn at_context(ctx: &IdeContext<'_>) -> bool {
    let Some(descriptor) = ctx.descriptor() else {
        return false;
    };
    // Cross-block aliases require a composed scope; decline this bounded proof.
    if descriptor.script.is_some() && descriptor.script_setup.is_some() {
        return false;
    }
    if ctx.is_in_template() {
        return inferred_template::at_context(ctx);
    }
    for script in [descriptor.script.as_ref(), descriptor.script_setup.as_ref()]
        .into_iter()
        .flatten()
    {
        let Some(offset) = ctx
            .offset
            .checked_sub(script.loc.start)
            .filter(|offset| *offset < script.content.len())
        else {
            continue;
        };
        return selected(
            &script.content,
            offset,
            script.lang.as_deref() == Some("tsx"),
        );
    }
    false
}

fn selected(source: &str, offset: usize, tsx: bool) -> bool {
    let allocator = Allocator::default();
    let parsed = Parser::new(
        &allocator,
        source,
        if tsx {
            SourceType::tsx()
        } else {
            SourceType::ts()
        },
    )
    .parse();
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return false;
    }
    let semantic = SemanticBuilder::new()
        .with_build_nodes(true)
        .build(&parsed.program)
        .semantic;
    let symbol = semantic.nodes().iter().find_map(|node| match node.kind() {
        AstKind::BindingIdentifier(binding)
            if (binding.span.start as usize..binding.span.end as usize).contains(&offset) =>
        {
            binding.symbol_id.get()
        }
        AstKind::IdentifierReference(reference)
            if (reference.span.start as usize..reference.span.end as usize).contains(&offset) =>
        {
            resolved(&semantic, reference)
        }
        _ => None,
    });
    let Some(symbol) = symbol else {
        return false;
    };
    if !semantic.scoping().symbol_redeclarations(symbol).is_empty() {
        return false;
    }
    let AstKind::VariableDeclarator(declaration) = semantic.symbol_declaration(symbol).kind()
    else {
        return false;
    };
    if !declaration.id.is_binding_identifier() {
        return false;
    }
    if let Some(annotation) = &declaration.type_annotation {
        return component_type(&semantic, &annotation.type_annotation, 0);
    }
    if let Some(Expression::NewExpression(call)) = &declaration.init {
        return matches!(&call.callee, Expression::Identifier(component) if vue_constructor(&semantic, component));
    }
    let Some(Expression::CallExpression(call)) = &declaration.init else {
        return false;
    };
    let Expression::Identifier(callee) = &call.callee else {
        return false;
    };
    let Some(symbol) = resolved(&semantic, callee) else {
        return false;
    };
    if !semantic.scoping().symbol_redeclarations(symbol).is_empty() {
        return false;
    }
    let node = semantic.symbol_declaration(symbol);
    if !matches!(node.kind(), AstKind::ImportSpecifier(import) if import.imported.name().as_str() == "useTemplateRef")
        || !matches!(semantic.nodes().parent_kind(node.id()), AstKind::ImportDeclaration(import) if matches!(import.source.value.as_str(), "vue" | "@vue/runtime-core" | "@vue/runtime-dom"))
    {
        return false;
    }
    call.type_arguments
        .as_ref()
        .filter(|args| args.params.len() == 1)
        .and_then(|args| args.params.first())
        .is_some_and(|ty| component_type(&semantic, ty, 0))
}

fn resolved(
    semantic: &Semantic<'_>,
    reference: &IdentifierReference<'_>,
) -> Option<oxc_syntax::symbol::SymbolId> {
    reference
        .reference_id
        .get()
        .and_then(|reference| semantic.scoping().get_reference(reference).symbol_id())
}

fn component_type(semantic: &Semantic<'_>, ty: &TSType<'_>, depth: usize) -> bool {
    if depth >= 8 {
        return false;
    }
    let TSType::TSTypeReference(reference) = ty else {
        return false;
    };
    let TSTypeName::IdentifierReference(name) = &reference.type_name else {
        return false;
    };
    if name.name == "InstanceType" && resolved(semantic, name).is_none() {
        let Some(arguments) = reference
            .type_arguments
            .as_ref()
            .filter(|args| args.params.len() == 1)
        else {
            return false;
        };
        let Some(TSType::TSTypeQuery(query)) = arguments.params.first() else {
            return false;
        };
        let TSTypeQueryExprName::IdentifierReference(component) = &query.expr_name else {
            return false;
        };
        return vue_constructor(semantic, component);
    }
    if reference.type_arguments.is_some() {
        return false;
    }
    let Some(symbol) = resolved(semantic, name) else {
        return false;
    };
    if !semantic.scoping().symbol_redeclarations(symbol).is_empty() {
        return false;
    }
    let AstKind::TSTypeAliasDeclaration(alias) = semantic.symbol_declaration(symbol).kind() else {
        return false;
    };
    alias.type_parameters.is_none() && component_type(semantic, &alias.type_annotation, depth + 1)
}

fn vue_constructor(semantic: &Semantic<'_>, component: &IdentifierReference<'_>) -> bool {
    let Some(symbol) = resolved(semantic, component) else {
        return false;
    };
    if !semantic.scoping().symbol_redeclarations(symbol).is_empty() {
        return false;
    }
    let node = semantic.symbol_declaration(symbol);
    matches!(node.kind(), AstKind::ImportDefaultSpecifier(_))
        && matches!(semantic.nodes().parent_kind(node.id()), AstKind::ImportDeclaration(import) if import.source.value.ends_with(".vue"))
}

#[cfg(test)]
mod tests {
    use super::selected;

    #[test]
    fn only_resolved_vue_instance_bindings_own_the_generated_display() {
        let imports =
            "import Child from './Child.vue'; import { useTemplateRef as pick } from 'vue'; ";
        for source in [
            "type Alias = InstanceType<typeof Child>; declare const value: Alias; value;",
            "const value = pick<InstanceType<typeof Child>>('child'); value;",
            "declare const value: InstanceType<typeof Child>; value;",
            "const value = new Child(); value;",
        ] {
            let source = format!("{imports}{source}");
            assert!(
                selected(&source, source.rfind("value;").unwrap(), false),
                "{source}"
            );
        }
        for source in [
            "import { make } from './authored'; const value = make(); value;",
            "import type { Authored } from './authored'; declare const value: Authored; value;",
            "type InstanceType<T> = T; declare const value: InstanceType<typeof Child>; value;",
            "import type { InstanceType } from './authored'; declare const value: InstanceType<typeof Child>; value;",
            "const pick = <T>(key: string) => key; const value = pick<InstanceType<typeof Child>>('child'); value;",
            "type Alias = Alias; declare const value: Alias; value;",
            "declare const value: InstanceType<typeof Child>; function nested(value: Authored) { value; }",
            "const value = pick<InstanceType<typeof Child>>('child') as Authored; value;",
        ] {
            let source = format!("{imports}{source}");
            assert!(
                !selected(&source, source.rfind("value;").unwrap(), false),
                "{source}"
            );
        }
        let source = "import Child from './authored'; declare const value: InstanceType<typeof Child>; value;";
        assert!(!selected(source, source.rfind("value;").unwrap(), false));
        let source = "import Child from './Child.vue'; import { useTemplateRef as pick } from './authored'; const value = pick<InstanceType<typeof Child>>('child'); value;";
        assert!(!selected(source, source.rfind("value;").unwrap(), false));
    }
    #[test]
    fn two_script_blocks_do_not_guess_a_shared_builtin_identity() {
        use crate::ide::IdeContext;
        use crate::server::ServerState;
        use tower_lsp::lsp_types::Url;
        let source = "<script lang=\"ts\">type InstanceType<T> = import('./authored').Authored</script><script setup lang=\"ts\">import Child from './Child.vue'; declare const value: InstanceType<typeof Child>; value;</script>";
        let state = ServerState::new();
        let uri = Url::parse("file:///workspace/Parent.vue").unwrap();
        let offset = source.rfind("value;").unwrap();
        let ctx = IdeContext::testing(&state, &uri, offset, source.to_owned());
        assert!(!super::at_context(&ctx));
    }
}
