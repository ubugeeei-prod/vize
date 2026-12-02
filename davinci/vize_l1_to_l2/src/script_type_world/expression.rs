use alloc::{boxed::Box, vec::Vec};
use oxc_ast::ast::{
    BindingPattern, FormalParameters, PropertyKey, TSInterfaceHeritage, TSLiteral,
    TSMethodSignatureKind, TSSignature, TSType,
};
use oxc_span::GetSpan;
use oxc_syntax::number::ToJsString;
use vize_l0::{CompactString, Span, ToCompactString};
use vize_l2::analysis::type_contracts::{
    TypeCallable, TypeExpression, TypeExpressionKind, TypeLiteral, TypeMember, TypeMemberKind,
    TypeMethodKind, TypeParameter,
};

pub(super) fn span(original: oxc_span::Span, start: u32) -> Span {
    Span::new(start + original.start, start + original.end)
}

pub(super) fn lower(ty: &TSType<'_>, start: u32) -> TypeExpression {
    let kind = match ty {
        TSType::TSTypeLiteral(literal) => {
            TypeExpressionKind::Members(members(&literal.members, start))
        }
        TSType::TSFunctionType(function) => TypeExpressionKind::Callable(callable(
            &function.params,
            function.this_param.is_some(),
            start,
        )),
        TSType::TSParenthesizedType(parenthesized) => TypeExpressionKind::Parenthesized(Box::new(
            lower(&parenthesized.type_annotation, start),
        )),
        TSType::TSIntersectionType(intersection) => TypeExpressionKind::Intersection(
            intersection
                .types
                .iter()
                .map(|ty| lower(ty, start))
                .collect(),
        ),
        TSType::TSUnionType(union) => {
            TypeExpressionKind::Union(union.types.iter().map(|ty| lower(ty, start)).collect())
        }
        TSType::TSTypeReference(reference) => TypeExpressionKind::Reference {
            name: span(reference.type_name.span(), start),
            arguments: reference
                .type_arguments
                .as_ref()
                .map(|arguments| arguments.params.iter().map(|ty| lower(ty, start)).collect()),
        },
        TSType::TSImportType(import) => TypeExpressionKind::Import {
            specifier: CompactString::new(import.source.value.as_str()),
            qualifier: import
                .qualifier
                .as_ref()
                .map(|name| span(name.span(), start)),
            arguments: import
                .type_arguments
                .as_ref()
                .map(|arguments| arguments.params.iter().map(|ty| lower(ty, start)).collect()),
            options: import
                .options
                .as_ref()
                .map(|options| span(options.span, start)),
        },
        TSType::TSLiteralType(literal) => TypeExpressionKind::Literal(match &literal.literal {
            TSLiteral::StringLiteral(literal) => {
                TypeLiteral::Text(CompactString::new(literal.value.as_str()))
            }
            // Events retain the existing numeric formatting policy, distinct
            // from JavaScript's cooked numeric property-key formatting below.
            TSLiteral::NumericLiteral(literal) => {
                TypeLiteral::Number(literal.value.to_compact_string())
            }
            TSLiteral::BooleanLiteral(literal) => TypeLiteral::Boolean(literal.value),
            TSLiteral::BigIntLiteral(literal) => {
                TypeLiteral::BigInt(CompactString::new(literal.value.as_str()))
            }
            _ => TypeLiteral::Unsupported,
        }),
        _ => TypeExpressionKind::Unsupported,
    };
    TypeExpression {
        span: span(ty.span(), start),
        kind,
    }
}

pub(super) fn heritage(heritage: &TSInterfaceHeritage<'_>, start: u32) -> TypeExpression {
    TypeExpression {
        span: span(heritage.span, start),
        kind: TypeExpressionKind::Reference {
            name: span(heritage.expression.span(), start),
            arguments: heritage
                .type_arguments
                .as_ref()
                .map(|arguments| arguments.params.iter().map(|ty| lower(ty, start)).collect()),
        },
    }
}

pub(super) fn members(signatures: &[TSSignature<'_>], start: u32) -> Vec<TypeMember> {
    signatures
        .iter()
        .map(|signature| {
            let kind = match signature {
                TSSignature::TSPropertySignature(property) => TypeMemberKind::Property {
                    property_key: property_key(&property.key, property.computed, false),
                    event_key: event_key(&property.key, property.computed),
                    annotation: property
                        .type_annotation
                        .as_ref()
                        .map(|annotation| span(annotation.type_annotation.span(), start)),
                    optional: property.optional,
                },
                TSSignature::TSMethodSignature(method) => TypeMemberKind::Method {
                    property_key: property_key(&method.key, method.computed, true),
                    event_key: event_key(&method.key, method.computed),
                    result: method
                        .return_type
                        .as_ref()
                        .map(|annotation| span(annotation.type_annotation.span(), start)),
                    optional: method.optional,
                    kind: match method.kind {
                        TSMethodSignatureKind::Method => TypeMethodKind::Method,
                        TSMethodSignatureKind::Get => TypeMethodKind::Getter,
                        TSMethodSignatureKind::Set => TypeMethodKind::Setter,
                    },
                },
                TSSignature::TSCallSignatureDeclaration(signature) => TypeMemberKind::Call(
                    callable(&signature.params, signature.this_param.is_some(), start),
                ),
                _ => TypeMemberKind::Unsupported,
            };
            TypeMember {
                span: span(signature.span(), start),
                kind,
            }
        })
        .collect()
}

fn callable(parameters: &FormalParameters<'_>, has_this: bool, start: u32) -> TypeCallable {
    TypeCallable {
        has_this,
        first_parameter: parameters.items.first().map(|first| TypeParameter {
            identifier: matches!(first.pattern, BindingPattern::BindingIdentifier(_)),
            annotation: first
                .type_annotation
                .as_ref()
                .map(|annotation| Box::new(lower(&annotation.type_annotation, start))),
        }),
    }
}

fn property_key(key: &PropertyKey<'_>, computed: bool, method: bool) -> Option<CompactString> {
    if method && computed {
        return None;
    }
    match key {
        PropertyKey::StaticIdentifier(identifier) if !computed => {
            Some(CompactString::new(identifier.name.as_str()))
        }
        PropertyKey::StringLiteral(literal) => Some(CompactString::new(literal.value.as_str())),
        PropertyKey::NumericLiteral(literal) => {
            Some(CompactString::new(literal.value.to_js_string()))
        }
        _ => None,
    }
}

fn event_key(key: &PropertyKey<'_>, computed: bool) -> Option<CompactString> {
    if computed {
        return None;
    }
    match key {
        PropertyKey::StaticIdentifier(identifier) => {
            Some(CompactString::new(identifier.name.as_str()))
        }
        PropertyKey::Identifier(identifier) => Some(CompactString::new(identifier.name.as_str())),
        PropertyKey::StringLiteral(literal) => Some(CompactString::new(literal.value.as_str())),
        _ => None,
    }
}
