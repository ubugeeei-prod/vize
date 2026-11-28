//! Only generated component metadata belongs to the declaration stripper.

use std::ops::Range;

use oxc_ast::ast::{
    BindingPattern, ExportDefaultDeclarationKind, Program, PropertyKey, Statement, TSLiteral,
    TSPropertySignature, TSSignature, TSType, TSTypeLiteral, TSTypeName, TSTypeQueryExprName,
    VariableDeclarationKind,
};
use oxc_span::{ContentEq, GetSpan};

pub(super) fn internal_field_ranges(program: &Program<'_>) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    let mut connected = None;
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
        for declarator in &declaration.declarations {
            let BindingPattern::BindingIdentifier(binding) = &declarator.id else {
                continue;
            };
            if binding.name != "__vize_component__" || declarator.init.is_some() {
                continue;
            }
            let Some(annotation) = &declarator.type_annotation else {
                continue;
            };
            if let Some(range) = separate_self_range(program, &annotation.type_annotation)
                && *connected.get_or_insert_with(|| connected_default(program))
            {
                ranges.push(range);
            }
            let Some(literal) = component_literal(&annotation.type_annotation) else {
                continue;
            };
            // Do not descend into public property types, interfaces, constructor
            // returns, or the authored branch of an Options API component.
            for member in &literal.members {
                let TSSignature::TSPropertySignature(property) = member else {
                    continue;
                };
                let PropertyKey::StaticIdentifier(key) = &property.key else {
                    continue;
                };
                if property.readonly
                    && !property.computed
                    && matches!(
                        key.name.as_str(),
                        "__vizeComponentMarker"
                            | "__vizeComponentSelf"
                            | "__vizeNativeFallthroughRoot"
                            | "__vizeFallthroughSource"
                            | "__vizeHasFallthroughProps"
                            | "__vizeFallthroughProps"
                    )
                {
                    ranges.push(property.span.start as usize..property.span.end as usize);
                }
            }
        }
    }
    ranges.sort_by_key(|range| range.start);
    ranges
}

/// The separate witness is private only on the generated module default. Keep
/// the older leading-field policy above unchanged for historical declarations.
fn connected_default(program: &Program<'_>) -> bool {
    let mut defaults = program.body.iter().filter_map(|statement| match statement {
        Statement::ExportDefaultDeclaration(export) => Some(&export.declaration),
        _ => None,
    });
    let Some(ExportDefaultDeclarationKind::Identifier(identifier)) = defaults.next() else {
        return false;
    };
    if defaults.next().is_some() || declared_type(program, "__vize_component__").is_none() {
        return false;
    }
    if identifier.name == "__vize_component__" {
        return true;
    }
    let Some(target) = declared_value_target(program, identifier.name.as_str()) else {
        return false;
    };
    // TypeScript adds `_default: typeof Name` when printing the generated
    // `export default Name as typeof Name`. Admit that one extra known hop.
    target == "__vize_component__"
        || declared_value_target(program, target) == Some("__vize_component__")
}

/// Content Mapper may give the default one generated value name. Require its
/// exact `declare const Name: typeof __vize_component__` connection, never an
/// initializer, namespace member, duplicate declaration, or arbitrary chain.
fn declared_value_target<'a, 'b>(program: &'b Program<'a>, name: &str) -> Option<&'b str> {
    let TSType::TSTypeQuery(query) = declared_type(program, name)? else {
        return None;
    };
    if query.type_arguments.is_some() {
        return None;
    }
    match &query.expr_name {
        TSTypeQueryExprName::IdentifierReference(identifier) => Some(identifier.name.as_str()),
        _ => None,
    }
}

fn declared_type<'a, 'b>(program: &'b Program<'a>, name: &str) -> Option<&'b TSType<'a>> {
    let mut found = None;
    for statement in &program.body {
        let Statement::VariableDeclaration(declaration) = statement else {
            continue;
        };
        for declarator in &declaration.declarations {
            if !matches!(&declarator.id, BindingPattern::BindingIdentifier(binding) if binding.name == name)
            {
                continue;
            }
            if found.is_some()
                || !declaration.declare
                || declaration.kind != VariableDeclarationKind::Const
                || declaration.declarations.len() != 1
                || declarator.init.is_some()
            {
                return None;
            }
            found = Some(&declarator.type_annotation.as_ref()?.type_annotation);
        }
    }
    found
}

fn separate_self_range<'a>(program: &Program<'a>, kind: &TSType<'a>) -> Option<Range<usize>> {
    let mut kind = unparenthesized(kind);
    // A generated public component name introduces one module-level alias.
    // Never follow authored aliases, generic instantiations, or alias chains.
    if let TSType::TSTypeReference(reference) = kind {
        let TSTypeName::IdentifierReference(name) = &reference.type_name else {
            return None;
        };
        if reference.type_arguments.is_some() {
            return None;
        }
        let mut aliases = program.body.iter().filter_map(|statement| match statement {
            Statement::TSTypeAliasDeclaration(alias) if alias.id.name == name.name => Some(alias),
            _ => None,
        });
        let alias = aliases.next()?;
        if aliases.next().is_some() || alias.type_parameters.is_some() {
            return None;
        }
        kind = unparenthesized(&alias.type_annotation);
    }
    let mut authored_constructor = false;
    if let TSType::TSConditionalType(conditional) = kind {
        if !type_reference(&conditional.check_type, "$AuthoredComponent")
            || !type_reference(&conditional.false_type, "$AuthoredComponent")
        {
            return None;
        }
        match &conditional.extends_type {
            TSType::TSObjectKeyword(_) => {}
            TSType::TSInferType(infer)
                if infer.type_parameter.name.name == "A"
                    && infer.type_parameter.default.is_none()
                    && matches!(
                        &infer.type_parameter.constraint,
                        Some(TSType::TSObjectKeyword(_))
                    ) =>
            {
                authored_constructor = true;
            }
            _ => return None,
        }
        kind = unparenthesized(&conditional.true_type);
    }
    let TSType::TSIntersectionType(intersection) = kind else {
        return None;
    };
    let (metadata, witness) = match intersection.types.as_slice() {
        [
            TSType::TSTypeLiteral(metadata),
            TSType::TSTypeLiteral(witness),
            tail @ ..,
        ] if generated_tail(tail, authored_constructor) => (metadata, witness),
        _ => return None,
    };
    let marker = named_property(metadata, "__vizeComponentMarker")?;
    let raw = named_property(metadata, "__vizeRawProps")?;
    if marker.optional
        || !matches!(&marker.type_annotation.as_ref()?.type_annotation,
            TSType::TSLiteralType(literal)
                if matches!(&literal.literal, TSLiteral::BooleanLiteral(value) if value.value))
        || !raw.optional
        || metadata.members.iter().any(|member| {
            matches!(member, TSSignature::TSPropertySignature(property)
                if property.key.static_name().is_some_and(|name| name == "__vizeComponentSelf"))
        })
        || !owned_witness(
            program,
            witness,
            &raw.type_annotation.as_ref()?.type_annotation,
            authored_constructor,
        )
    {
        return None;
    }
    let range = metadata.span.end as usize..witness.span.end as usize;
    let separator = program
        .source_text
        .get(metadata.span.end as usize..witness.span.start as usize)?;
    if separator.trim() != "&"
        || program.comments.iter().any(|comment| {
            comment.span.start < range.end as u32 && comment.span.end > range.start as u32
        })
    {
        return None;
    }
    Some(range)
}

fn generated_tail(tail: &[TSType<'_>], authored: bool) -> bool {
    let tail = if authored {
        let Some((first, rest)) = tail.split_first() else {
            return false;
        };
        if !type_reference(first, "A") {
            return false;
        }
        rest
    } else {
        tail
    };
    matches!(tail, [constructor, options]
        if type_reference(constructor, "$ComponentConstructor")
            && type_reference(options, "$VueComponentOptions"))
}

fn named_property<'a, 'b>(
    literal: &'b TSTypeLiteral<'a>,
    name: &str,
) -> Option<&'b TSPropertySignature<'a>> {
    let mut properties = literal.members.iter().filter_map(|member| match member {
        TSSignature::TSPropertySignature(property)
            if property.key.static_name().is_some_and(|key| key == name) =>
        {
            Some(property.as_ref())
        }
        _ => None,
    });
    let property = properties.next()?;
    if properties.next().is_some()
        || !property.readonly
        || property.computed
        || !matches!(&property.key, PropertyKey::StaticIdentifier(_))
    {
        return None;
    }
    Some(property)
}

fn owned_witness<'a>(
    program: &Program<'a>,
    literal: &TSTypeLiteral<'a>,
    props: &TSType<'a>,
    authored: bool,
) -> bool {
    if literal.members.len() != 1 {
        return false;
    }
    let Some(field) = named_property(literal, "__vizeComponentSelf") else {
        return false;
    };
    if !field.optional {
        return false;
    }
    let Some(annotation) = &field.type_annotation else {
        return false;
    };
    let TSType::TSIntersectionType(intersection) = unparenthesized(&annotation.type_annotation)
    else {
        return false;
    };
    let [call, data] = intersection.types.as_slice() else {
        return false;
    };
    let TSType::TSFunctionType(call) = unparenthesized(call) else {
        return false;
    };
    let TSType::TSTypeLiteral(data) = unparenthesized(data) else {
        return false;
    };
    if call.type_parameters.is_some()
        || call.this_param.is_some()
        || !call.params.items.is_empty()
        || call.params.rest.is_some()
        || data.members.len() != 2
    {
        return false;
    }
    if !matches!(&call.return_type.type_annotation, TSType::TSTypeQuery(query)
        if query.type_arguments.is_none() && matches!(&query.expr_name,
            TSTypeQueryExprName::IdentifierReference(name) if name.name == "__vize_component__"))
    {
        return false;
    }
    let (Some(raw), Some(source)) = (named_property(data, "raw"), named_property(data, "props"))
    else {
        return false;
    };
    let (Some(raw_type), Some(source_type)) = (&raw.type_annotation, &source.type_annotation)
    else {
        return false;
    };
    if raw.optional || source.optional || raw.span.start > source.span.start {
        return false;
    }
    if authored {
        if !matches!(&raw_type.type_annotation, TSType::TSUnknownKeyword(_)) {
            return false;
        }
        let TSType::TSIntersectionType(enriched) = &source_type.type_annotation else {
            return false;
        };
        let [base, extension] = enriched.types.as_slice() else {
            return false;
        };
        base.content_eq(props) && owned_setup_extension(program, extension)
    } else {
        full_instance_raw(&raw_type.type_annotation)
            && source_type.type_annotation.content_eq(props)
    }
}

fn full_instance_raw(kind: &TSType<'_>) -> bool {
    let TSType::TSConditionalType(conditional) = unparenthesized(kind) else {
        return false;
    };
    if !type_reference(&conditional.check_type, "$ComponentInstance")
        || !type_reference(&conditional.true_type, "__P")
        || !matches!(&conditional.false_type, TSType::TSUnknownKeyword(_))
    {
        return false;
    }
    let TSType::TSTypeLiteral(literal) = &conditional.extends_type else {
        return false;
    };
    if literal.members.len() != 1 {
        return false;
    }
    let Some(raw) = named_property(literal, "__vizeRawProps") else {
        return false;
    };
    let Some(annotation) = &raw.type_annotation else {
        return false;
    };
    raw.optional
        && matches!(&annotation.type_annotation, TSType::TSInferType(infer)
        if infer.type_parameter.name.name == "__P" && infer.type_parameter.constraint.is_none()
            && infer.type_parameter.default.is_none())
}

fn owned_setup_extension(program: &Program<'_>, kind: &TSType<'_>) -> bool {
    // This generated-only extension has no authored text. Compare its exact
    // tokens against the emitter and declaration-printer spellings. The
    // printer adds exactly three terminal semicolons; authored tokens and
    // arbitrary separator changes are never normalized.
    const OWNED: &str = "$AuthoredComponent extends { setup?: { (this: void, props: infer A, ...args: any[]): any; (this: void, props: infer B, ...args: any[]): any; (this: void, props: infer D, ...args: any[]): any; (this: void, props: infer E, ...args: any[]): any } } ? { [K in (A extends unknown ? keyof A : never) | (B extends unknown ? keyof B : never) | (D extends unknown ? keyof D : never) | (E extends unknown ? keyof E : never)]: unknown } : {}";
    const PRINTED: &str = "$AuthoredComponent extends { setup?: { (this: void, props: infer A, ...args: any[]): any; (this: void, props: infer B, ...args: any[]): any; (this: void, props: infer D, ...args: any[]): any; (this: void, props: infer E, ...args: any[]): any; }; } ? { [K in (A extends unknown ? keyof A : never) | (B extends unknown ? keyof B : never) | (D extends unknown ? keyof D : never) | (E extends unknown ? keyof E : never)]: unknown; } : {}";
    let span = unparenthesized(kind).span();
    program
        .source_text
        .get(span.start as usize..span.end as usize)
        .is_some_and(|source| {
            [OWNED, PRINTED].into_iter().any(|expected| {
                source
                    .bytes()
                    .filter(|byte| !byte.is_ascii_whitespace())
                    .eq(expected.bytes().filter(|byte| !byte.is_ascii_whitespace()))
            })
        })
}

fn type_reference(kind: &TSType<'_>, name: &str) -> bool {
    matches!(unparenthesized(kind), TSType::TSTypeReference(reference)
        if reference.type_arguments.is_none()
            && matches!(&reference.type_name, TSTypeName::IdentifierReference(identifier) if identifier.name == name))
}

fn unparenthesized<'a, 'b>(mut kind: &'b TSType<'a>) -> &'b TSType<'a> {
    while let TSType::TSParenthesizedType(parenthesized) = kind {
        kind = &parenthesized.type_annotation;
    }
    kind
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

/// Preserve the established pretty-printed output, without deleting adjacent
/// authored tokens or comments when TypeScript puts two members on one line.
pub(super) fn include_line_whitespace(source: &str, range: Range<usize>) -> Range<usize> {
    let (Some(before), Some(after)) = (source.get(..range.start), source.get(range.end..)) else {
        return range;
    };
    let leading = before.rsplit('\n').next().unwrap_or_default();
    let trailing = after.split_inclusive('\n').next().unwrap_or_default();
    if leading.trim().is_empty() && trailing.trim().is_empty() {
        range.start - leading.len()..range.end + trailing.len()
    } else {
        range
    }
}
