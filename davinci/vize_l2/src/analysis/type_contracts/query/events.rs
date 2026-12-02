use super::{TypeContractInput, TypeContractWorld};
use crate::analysis::{
    type_contracts::{
        TypeCallable, TypeDeclarationSyntaxKind, TypeExpression, TypeExpressionKind, TypeLiteral,
        TypeMemberKind,
    },
    type_world::{TypeDeclarationId, TypeLookup},
};
use alloc::vec::Vec;
use vize_l0::{CompactString, FxHashSet};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ScopedTypeEvents {
    pub events: Vec<CompactString>,
    pub complete: bool,
}
pub fn resolve_events(
    world: &impl TypeContractWorld,
    module: &str,
    input: TypeContractInput<'_>,
) -> ScopedTypeEvents {
    Events { world }.expression(
        module,
        input,
        &FxHashSet::default(),
        &mut FxHashSet::default(),
    )
}
pub fn resolve_declaration_events(
    world: &impl TypeContractWorld,
    id: &TypeDeclarationId,
) -> ScopedTypeEvents {
    Events { world }.declaration(id, &mut FxHashSet::default())
}
struct Events<'a, W: TypeContractWorld> {
    world: &'a W,
}
impl<W: TypeContractWorld> Events<'_, W> {
    fn expression(
        &self,
        module: &str,
        input: TypeContractInput<'_>,
        bound: &FxHashSet<CompactString>,
        visiting: &mut FxHashSet<TypeDeclarationId>,
    ) -> ScopedTypeEvents {
        if visiting.len() >= 128 {
            return ScopedTypeEvents::default();
        }
        match &input.expression.kind {
            TypeExpressionKind::Members(members) => {
                let mut output = ScopedTypeEvents {
                    complete: true,
                    ..ScopedTypeEvents::default()
                };
                for member in members {
                    match &member.kind {
                        TypeMemberKind::Call(callable) => {
                            combine(&mut output, parameter_events(callable))
                        }
                        TypeMemberKind::Property { event_key, .. }
                        | TypeMemberKind::Method { event_key, .. } => {
                            if let Some(key) = event_key {
                                output.events.push(key.clone());
                            } else {
                                output.complete = false;
                            }
                        }
                        _ => output.complete = false,
                    }
                }
                deduplicate(&mut output.events);
                output
            }
            TypeExpressionKind::Callable(callable) => parameter_events(callable),
            TypeExpressionKind::Parenthesized(inner) => self.expression(
                module,
                TypeContractInput {
                    expression: inner,
                    text: input.text,
                },
                bound,
                visiting,
            ),
            TypeExpressionKind::Intersection(parts) | TypeExpressionKind::Union(parts) => {
                let mut output = ScopedTypeEvents {
                    complete: true,
                    ..ScopedTypeEvents::default()
                };
                for part in parts {
                    combine(
                        &mut output,
                        self.expression(
                            module,
                            TypeContractInput {
                                expression: part,
                                text: input.text,
                            },
                            bound,
                            visiting,
                        ),
                    );
                }
                output
            }
            TypeExpressionKind::Reference { name, arguments } => {
                let Some(name) = input.text.text(*name) else {
                    return ScopedTypeEvents::default();
                };
                if bound.contains(name) {
                    return ScopedTypeEvents::default();
                }
                let mut output = match self.world.resolve(module, name) {
                    TypeLookup::Found(id) => self.declaration(&id, visiting),
                    TypeLookup::Unknown(_) => ScopedTypeEvents::default(),
                };
                if arguments.is_some() {
                    output.complete = false;
                }
                output
            }
            TypeExpressionKind::Import {
                specifier,
                qualifier,
                arguments,
                options,
            } => {
                let Some(name) = qualifier.and_then(|span| input.text.text(span)) else {
                    return ScopedTypeEvents::default();
                };
                let mut output = match self.world.resolve_import(module, specifier, name) {
                    TypeLookup::Found(id) => self.declaration(&id, visiting),
                    TypeLookup::Unknown(_) => ScopedTypeEvents::default(),
                };
                if arguments.is_some() || options.is_some() {
                    output.complete = false;
                }
                output
            }
            _ => ScopedTypeEvents::default(),
        }
    }
    fn declaration(
        &self,
        id: &TypeDeclarationId,
        visiting: &mut FxHashSet<TypeDeclarationId>,
    ) -> ScopedTypeEvents {
        if !visiting.insert(id.clone()) {
            return ScopedTypeEvents::default();
        }
        let Some(declaration) = self.world.declaration(id) else {
            visiting.remove(id);
            return ScopedTypeEvents::default();
        };
        let mut output = ScopedTypeEvents {
            complete: true,
            ..ScopedTypeEvents::default()
        };
        let bound = FxHashSet::from_iter(declaration.binders.iter().cloned());
        if declaration.kind == TypeDeclarationSyntaxKind::Interface {
            for base in declaration.extends {
                combine(
                    &mut output,
                    self.expression(
                        &id.module,
                        TypeContractInput {
                            expression: base,
                            text: declaration.body.text,
                        },
                        &bound,
                        visiting,
                    ),
                );
            }
        }
        combine(
            &mut output,
            self.expression(&id.module, declaration.body, &bound, visiting),
        );
        visiting.remove(id);
        output
    }
}
fn parameter_events(callable: &TypeCallable) -> ScopedTypeEvents {
    let mut output = ScopedTypeEvents {
        complete: true,
        ..ScopedTypeEvents::default()
    };
    if callable.has_this {
        output.complete = false;
        return output;
    }
    let Some(parameter) = &callable.first_parameter else {
        output.complete = false;
        return output;
    };
    if !parameter.identifier {
        output.complete = false;
        return output;
    }
    let Some(annotation) = parameter.annotation.as_deref() else {
        output.complete = false;
        return output;
    };
    let mut expression = annotation;
    while let TypeExpressionKind::Parenthesized(inner) = &expression.kind {
        expression = inner;
    }
    if let TypeExpressionKind::Union(parts) = &expression.kind {
        for part in parts {
            push_literal(&mut output, part);
        }
    } else {
        push_literal(&mut output, expression);
    }
    output
}
fn push_literal(output: &mut ScopedTypeEvents, expression: &TypeExpression) {
    let value = match &expression.kind {
        TypeExpressionKind::Literal(
            TypeLiteral::Text(value) | TypeLiteral::Number(value) | TypeLiteral::BigInt(value),
        ) => Some(value.clone()),
        TypeExpressionKind::Literal(TypeLiteral::Boolean(value)) => {
            Some(CompactString::new(if *value { "true" } else { "false" }))
        }
        _ => None,
    };
    if let Some(value) = value {
        output.events.push(value);
    } else {
        output.complete = false;
    }
}
fn combine(output: &mut ScopedTypeEvents, addition: ScopedTypeEvents) {
    output.complete &= addition.complete;
    output.events.extend(addition.events);
    deduplicate(&mut output.events);
}
fn deduplicate(events: &mut Vec<CompactString>) {
    let mut names = FxHashSet::default();
    events.retain(|name| names.insert(name.clone()));
}
