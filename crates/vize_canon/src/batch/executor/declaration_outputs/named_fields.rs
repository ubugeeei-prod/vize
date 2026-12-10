//! Strip owned metadata through the exact generated equality-guard reference,
//! or through the component type a checked default export is named by.

use std::ops::Range;

use oxc_ast::ast::{
    BindingPattern, Program, PropertyKey, Statement, TSLiteral, TSSignature, TSType, TSTypeLiteral,
    TSTypeName, VariableDeclarationKind,
};

pub(super) fn internal_field_ranges(program: &Program<'_>) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    for statement in &program.body {
        let Statement::VariableDeclaration(declaration) = statement else {
            continue;
        };
        if !declaration.declare
            || declaration.kind != VariableDeclarationKind::Const
            || declaration.declarations.len() != 1
        {
            continue;
        }
        let Some(declarator) = declaration.declarations.first() else {
            continue;
        };
        let BindingPattern::BindingIdentifier(binding) = &declarator.id else {
            continue;
        };
        if binding.name != "__vize_component__" || declarator.init.is_some() {
            continue;
        }
        let Some(annotation) = &declarator.type_annotation else {
            continue;
        };
        // A checked component's type is named after its file
        // (`declare const __vize_component__: AppComponent;`); its metadata
        // literal is the same one an anonymous export carries.
        let (name, named_type) = match original_name(&annotation.type_annotation) {
            Some(name) => (name, false),
            None => match reference_name(&annotation.type_annotation) {
                Some(name) => (name, true),
                None => continue,
            },
        };
        let literal = program.body.iter().find_map(|statement| {
            let Statement::TSTypeAliasDeclaration(alias) = statement else {
                return None;
            };
            (alias.id.name == name)
                .then(|| component_literal(&alias.type_annotation))
                .flatten()
        });
        let Some(literal) = literal else { continue };
        // Stay in the original component's first metadata literal. Authored
        // branches, nested public properties and interface members stay intact.
        for member in &literal.members {
            let TSSignature::TSPropertySignature(property) = member else {
                continue;
            };
            let PropertyKey::StaticIdentifier(key) = &property.key else {
                continue;
            };
            let owned = matches!(
                key.name.as_str(),
                "__vizeComponentMarker"
                    | "__vizeNativeFallthroughRoot"
                    | "__vizeFallthroughSource"
                    | "__vizeHasFallthroughProps"
                    | "__vizeFallthroughProps"
            ) || named_type
                && matches!(
                    key.name.as_str(),
                    "__vizeAuthoredOptions" | "__vizeNormalScriptEmits"
                );
            if property.readonly && !property.computed && owned {
                ranges.push(property.span.start as usize..property.span.end as usize);
            }
        }
    }
    ranges
}

fn reference_name<'a>(kind: &'a TSType<'_>) -> Option<&'a str> {
    let TSType::TSTypeReference(reference) = kind else {
        return None;
    };
    let TSTypeName::IdentifierReference(name) = &reference.type_name else {
        return None;
    };
    reference
        .type_arguments
        .is_none()
        .then(|| name.name.as_str())
}

fn original_name<'a>(kind: &'a TSType<'_>) -> Option<&'a str> {
    let TSType::TSConditionalType(conditional) = kind else {
        return None;
    };
    let TSType::TSTypeReference(equal) = &conditional.check_type else {
        return None;
    };
    let TSTypeName::IdentifierReference(equal_name) = &equal.type_name else {
        return None;
    };
    let TSType::TSLiteralType(literal) = &conditional.extends_type else {
        return None;
    };
    if !matches!(&literal.literal, TSLiteral::BooleanLiteral(value) if value.value) {
        return None;
    }
    let arguments = &equal.type_arguments.as_ref()?.params;
    let [original, named] = arguments.as_slice() else {
        return None;
    };
    let original = reference_name(original)?;
    let named = reference_name(named)?;
    let prefix = original.strip_suffix("Original")?;
    let index: usize = prefix
        .strip_prefix("__vizeComponent")?
        .strip_suffix('_')?
        .parse()
        .ok()?;
    (index < 16
        && equal_name.name.strip_suffix("Equal") == Some(prefix)
        && named.strip_suffix("Named") == Some(prefix)
        && reference_name(&conditional.true_type) == Some(named)
        && reference_name(&conditional.false_type) == Some(original))
    .then_some(original)
}

fn component_literal<'a, 'b>(kind: &'b TSType<'a>) -> Option<&'b TSTypeLiteral<'a>> {
    match kind {
        TSType::TSTypeLiteral(literal) => Some(literal),
        TSType::TSIntersectionType(intersection) => component_literal(intersection.types.first()?),
        TSType::TSConditionalType(conditional) => component_literal(&conditional.true_type),
        TSType::TSParenthesizedType(parenthesized) => {
            component_literal(&parenthesized.type_annotation)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests;
