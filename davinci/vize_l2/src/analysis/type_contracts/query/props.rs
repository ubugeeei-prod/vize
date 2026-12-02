use super::{TypeContractInput, TypeContractWorld};
use crate::analysis::{
    type_contracts::{
        TypeDeclarationSyntaxKind, TypeExpression, TypeExpressionKind, TypeLiteral, TypeMemberKind,
        TypeMethodKind,
    },
    type_world::{TypeDeclarationId, TypeLookup, UnknownTypeReason},
};
use alloc::vec::Vec;
use vize_l0::{CompactString, FxHashSet, cstr};

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ScopedTypeProperties {
    pub properties: Vec<ScopedTypeProperty>,
    pub complete: bool,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopedTypeProperty {
    pub name: CompactString,
    pub prop_type: Option<CompactString>,
    pub optional: bool,
    pub module: CompactString,
}

pub fn resolve_properties(
    world: &impl TypeContractWorld,
    module: &str,
    input: TypeContractInput<'_>,
) -> ScopedTypeProperties {
    Properties { world }.expression(
        module,
        input,
        &FxHashSet::default(),
        &mut FxHashSet::default(),
    )
}
pub fn resolve_declaration_properties(
    world: &impl TypeContractWorld,
    id: &TypeDeclarationId,
) -> ScopedTypeProperties {
    Properties { world }.declaration(id, &mut FxHashSet::default())
}
struct Properties<'a, W: TypeContractWorld> {
    world: &'a W,
}
impl<W: TypeContractWorld> Properties<'_, W> {
    fn expression(
        &self,
        module: &str,
        input: TypeContractInput<'_>,
        bound: &FxHashSet<CompactString>,
        visiting: &mut FxHashSet<TypeDeclarationId>,
    ) -> ScopedTypeProperties {
        if visiting.len() >= 128 {
            return ScopedTypeProperties::default();
        }
        match &input.expression.kind {
            TypeExpressionKind::Members(members) => {
                let mut output = ScopedTypeProperties {
                    complete: true,
                    ..ScopedTypeProperties::default()
                };
                for member in members {
                    let (key, annotation, optional) = match &member.kind {
                        TypeMemberKind::Property {
                            property_key,
                            annotation,
                            optional,
                            ..
                        } => (property_key, annotation, optional),
                        TypeMemberKind::Method {
                            kind: TypeMethodKind::Method,
                            property_key,
                            result,
                            optional,
                            ..
                        } => (property_key, result, optional),
                        TypeMemberKind::Method { .. } => continue,
                        _ => {
                            output.complete = false;
                            continue;
                        }
                    };
                    let Some(name) = key else {
                        output.complete = false;
                        continue;
                    };
                    let prop_type = annotation
                        .and_then(|span| input.text.text(span))
                        .map(CompactString::new);
                    if annotation.is_some() && prop_type.is_none() {
                        output.complete = false;
                    }
                    output.properties.push(ScopedTypeProperty {
                        name: name.clone(),
                        prop_type,
                        optional: *optional,
                        module: CompactString::new(module),
                    });
                }
                output
            }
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
                let union = matches!(&input.expression.kind, TypeExpressionKind::Union(_));
                let mut output = ScopedTypeProperties {
                    complete: true,
                    ..ScopedTypeProperties::default()
                };
                for part in parts {
                    let addition = self.expression(
                        module,
                        TypeContractInput {
                            expression: part,
                            text: input.text,
                        },
                        bound,
                        visiting,
                    );
                    if union {
                        combine_union(&mut output, addition);
                    } else {
                        combine(&mut output, addition, false);
                    }
                }
                output
            }
            TypeExpressionKind::Reference { name, arguments } => {
                let Some(name) = input.text.text(*name) else {
                    return ScopedTypeProperties::default();
                };
                if bound.contains(name) {
                    return ScopedTypeProperties::default();
                }
                match self.world.resolve(module, name) {
                    TypeLookup::Found(id) => self.declaration(&id, visiting),
                    TypeLookup::Unknown(unknown)
                        if unknown.reason == UnknownTypeReason::Unbound =>
                    {
                        self.utility(module, input, name, arguments.as_deref(), bound, visiting)
                    }
                    TypeLookup::Unknown(_) => ScopedTypeProperties::default(),
                }
            }
            TypeExpressionKind::Import {
                specifier,
                qualifier,
                options,
                ..
            } => {
                let Some(name) = qualifier.and_then(|span| input.text.text(span)) else {
                    return ScopedTypeProperties::default();
                };
                let mut output = match self.world.resolve_import(module, specifier, name) {
                    TypeLookup::Found(id) => self.declaration(&id, visiting),
                    TypeLookup::Unknown(_) => ScopedTypeProperties::default(),
                };
                // Options are retained facts, but this query has no resolution-mode authority.
                if options.is_some() {
                    output.complete = false;
                }
                output
            }
            _ => ScopedTypeProperties::default(),
        }
    }
    fn declaration(
        &self,
        id: &TypeDeclarationId,
        visiting: &mut FxHashSet<TypeDeclarationId>,
    ) -> ScopedTypeProperties {
        if visiting.len() >= 128 || !visiting.insert(id.clone()) {
            return ScopedTypeProperties::default();
        }
        let Some(declaration) = self.world.declaration(id) else {
            visiting.remove(id);
            return ScopedTypeProperties::default();
        };
        let bound = FxHashSet::from_iter(declaration.binders.iter().cloned());
        let mut output = ScopedTypeProperties {
            complete: true,
            ..ScopedTypeProperties::default()
        };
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
                    false,
                );
            }
        }
        combine(
            &mut output,
            self.expression(&id.module, declaration.body, &bound, visiting),
            declaration.kind == TypeDeclarationSyntaxKind::Interface,
        );
        visiting.remove(id);
        output
    }
    fn utility(
        &self,
        module: &str,
        input: TypeContractInput<'_>,
        name: &str,
        arguments: Option<&[TypeExpression]>,
        bound: &FxHashSet<CompactString>,
        visiting: &mut FxHashSet<TypeDeclarationId>,
    ) -> ScopedTypeProperties {
        if !matches!(name, "Partial" | "Required" | "Readonly" | "Pick" | "Omit") {
            return ScopedTypeProperties::default();
        }
        let Some(arguments) = arguments else {
            return ScopedTypeProperties::default();
        };
        let Some(base) = arguments.first() else {
            return ScopedTypeProperties::default();
        };
        let mut output = self.expression(
            module,
            TypeContractInput {
                expression: base,
                text: input.text,
            },
            bound,
            visiting,
        );
        match name {
            "Partial" => output
                .properties
                .iter_mut()
                .for_each(|prop| prop.optional = true),
            "Required" => output
                .properties
                .iter_mut()
                .for_each(|prop| prop.optional = false),
            "Pick" | "Omit" => {
                let Some(keys) = arguments.get(1).and_then(literal_keys) else {
                    return ScopedTypeProperties::default();
                };
                output
                    .properties
                    .retain(|prop| keys.contains(&prop.name) == (name == "Pick"));
            }
            _ => {}
        }
        output
    }
}
fn literal_keys(expression: &TypeExpression) -> Option<FxHashSet<CompactString>> {
    match &expression.kind {
        TypeExpressionKind::Literal(TypeLiteral::Text(value)) => {
            Some(FxHashSet::from_iter([value.clone()]))
        }
        TypeExpressionKind::Union(parts) => {
            let mut keys = FxHashSet::default();
            for part in parts {
                keys.extend(literal_keys(part)?);
            }
            Some(keys)
        }
        _ => None,
    }
}
fn combine(
    output: &mut ScopedTypeProperties,
    addition: ScopedTypeProperties,
    override_existing: bool,
) {
    output.complete &= addition.complete;
    for prop in addition.properties {
        if let Some(previous) = output
            .properties
            .iter_mut()
            .find(|previous| previous.name == prop.name)
        {
            if override_existing {
                *previous = prop;
            } else if previous != &prop {
                output.complete = false;
                previous.prop_type = None;
                previous.optional &= prop.optional;
            }
        } else {
            output.properties.push(prop);
        }
    }
}
fn combine_union(output: &mut ScopedTypeProperties, addition: ScopedTypeProperties) {
    output.complete &= addition.complete;
    for prop in addition.properties {
        if let Some(previous) = output
            .properties
            .iter_mut()
            .find(|previous| previous.name == prop.name)
        {
            previous.optional |= prop.optional;
            if previous.module != prop.module {
                output.complete = false;
                previous.prop_type = None;
            } else if previous.prop_type != prop.prop_type {
                match (&previous.prop_type, &prop.prop_type) {
                    (Some(left), Some(right)) => {
                        previous.prop_type = Some(cstr!("({left}) | ({right})"))
                    }
                    _ => {
                        output.complete = false;
                        previous.prop_type = None;
                    }
                }
            }
        } else {
            output.properties.push(prop);
        }
    }
}
