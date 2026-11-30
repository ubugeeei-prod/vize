//! Keep a direct SFC value alias named in declarations instead of serializing
//! the generated component's private helper types into an ordinary TS module.

use oxc_ast::ast::{
    BindingPattern, Declaration, Expression, ImportDeclarationSpecifier, Program, Statement,
    VariableDeclaration,
};
use vize_carton::{FxHashSet, String, cstr};

pub(super) fn alias_annotations(program: &Program<'_>) -> Vec<(u32, u32, String)> {
    let imports: FxHashSet<_> = program
        .body
        .iter()
        .filter_map(|statement| match statement {
            Statement::ImportDeclaration(import) => Some(import),
            _ => None,
        })
        .filter(|import| {
            let source = import.source.value.as_str();
            source.ends_with(".vue") || source.ends_with(".vue.ts") || source.ends_with(".vue.tsx")
        })
        .flat_map(|import| import.specifiers.iter().flatten())
        .filter_map(|specifier| match specifier {
            ImportDeclarationSpecifier::ImportDefaultSpecifier(default) => {
                Some(default.local.name.as_str())
            }
            ImportDeclarationSpecifier::ImportSpecifier(named)
                if named.imported.name() == "default" =>
            {
                Some(named.local.name.as_str())
            }
            _ => None,
        })
        .collect();
    if imports.is_empty() {
        return Vec::new();
    }
    let mut annotations = Vec::new();
    for statement in &program.body {
        let declaration = match statement {
            Statement::VariableDeclaration(declaration) => Some(declaration.as_ref()),
            Statement::ExportNamedDeclaration(export) => match export.declaration.as_ref() {
                Some(Declaration::VariableDeclaration(declaration)) => Some(declaration.as_ref()),
                _ => None,
            },
            _ => None,
        };
        if let Some(declaration) = declaration {
            append_alias_annotations(declaration, &imports, &mut annotations);
        }
    }
    annotations
}

fn append_alias_annotations(
    declaration: &VariableDeclaration<'_>,
    imports: &FxHashSet<&str>,
    annotations: &mut Vec<(u32, u32, String)>,
) {
    for variable in &declaration.declarations {
        if variable.type_annotation.is_some() {
            continue;
        }
        let BindingPattern::BindingIdentifier(binding) = &variable.id else {
            continue;
        };
        let Some(Expression::Identifier(component)) = &variable.init else {
            continue;
        };
        if imports.contains(component.name.as_str()) {
            annotations.push((
                binding.span.end,
                binding.span.end,
                cstr!(": typeof {}", component.name),
            ));
        }
    }
}
