//! The first local contract queries over the immutable original declaration owner.
//! Imported modules require a distinct retained world; this view never reparses
//! a string or accepts a mutable compatibility projection as native evidence.
use super::{DeclarationTypeQuery, OriginalTypeDeclarations, OriginalTypeQueryError};
use vize_l0::CompactString;
use vize_l2::analysis::{
    type_contracts::{
        ContractText, ScopedTypeEvents, ScopedTypeProperties, TypeContractInput, TypeContractWorld,
        TypeDeclarationContract, TypeScopeBindingKind, resolve_declaration_events,
        resolve_declaration_properties,
    },
    type_world::{TypeDeclarationId, TypeLookup, UnknownTypeReason, UnknownTypeReference},
};
impl OriginalTypeDeclarations {
    /// Query the selected declaration in this actual original block only.
    /// `module` is the caller's lexical identity, retained in member results;
    /// it supplies no import, filesystem or native whole-world authority.
    pub fn local_properties(
        &self,
        query: &DeclarationTypeQuery<'_>,
        module: &str,
    ) -> Result<ScopedTypeProperties, OriginalTypeQueryError> {
        self.expression(query)?;
        Ok(resolve_declaration_properties(
            &LocalWorld {
                owner: self,
                identity: module,
            },
            &TypeDeclarationId {
                module: CompactString::new(module),
                name: self.declarations[query.index].name.clone(),
            },
        ))
    }
    pub fn local_events(
        &self,
        query: &DeclarationTypeQuery<'_>,
        module: &str,
    ) -> Result<ScopedTypeEvents, OriginalTypeQueryError> {
        self.expression(query)?;
        Ok(resolve_declaration_events(
            &LocalWorld {
                owner: self,
                identity: module,
            },
            &TypeDeclarationId {
                module: CompactString::new(module),
                name: self.declarations[query.index].name.clone(),
            },
        ))
    }
}
struct LocalWorld<'a> {
    owner: &'a OriginalTypeDeclarations,
    identity: &'a str,
}
impl LocalWorld<'_> {
    fn unknown(&self, module: &str, name: &str, reason: UnknownTypeReason) -> TypeLookup {
        TypeLookup::Unknown(UnknownTypeReference {
            module: CompactString::new(module),
            name: CompactString::new(name),
            reason,
        })
    }
}
impl TypeContractWorld for LocalWorld<'_> {
    fn resolve(&self, module: &str, name: &str) -> TypeLookup {
        if module != self.identity {
            return self.unknown(module, name, UnknownTypeReason::MissingModule);
        }
        let mut matches = self
            .owner
            .declarations
            .iter()
            .filter(|declaration| declaration.name == name);
        if matches.next().is_none() {
            if let Some(binding) = self
                .owner
                .scope_bindings
                .iter()
                .find(|binding| binding.name == name)
            {
                return self.unknown(
                    module,
                    name,
                    match binding.kind {
                        TypeScopeBindingKind::Import { .. }
                        | TypeScopeBindingKind::ImportEquals { .. } => {
                            UnknownTypeReason::MissingModule
                        }
                        _ => UnknownTypeReason::UnsupportedDeclaration,
                    },
                );
            }
            if !self.owner.scope_issues.is_empty() {
                return self.unknown(module, name, UnknownTypeReason::UnsupportedDeclaration);
            }
            return self.unknown(module, name, UnknownTypeReason::Unbound);
        }
        if matches.next().is_some() {
            return self.unknown(module, name, UnknownTypeReason::UnsupportedDeclaration);
        }
        if self
            .owner
            .scope_bindings
            .iter()
            .filter(|binding| binding.name == name)
            .count()
            != 1
        {
            return self.unknown(module, name, UnknownTypeReason::UnsupportedDeclaration);
        }
        TypeLookup::Found(TypeDeclarationId {
            module: CompactString::new(module),
            name: CompactString::new(name),
        })
    }
    fn resolve_import(&self, _module: &str, specifier: &str, name: &str) -> TypeLookup {
        self.unknown(specifier, name, UnknownTypeReason::MissingModule)
    }
    fn declaration(&self, id: &TypeDeclarationId) -> Option<TypeDeclarationContract<'_>> {
        if id.module != self.identity {
            return None;
        }
        let mut matches = self
            .owner
            .declarations
            .iter()
            .filter(|declaration| declaration.name == id.name);
        let declaration = matches.next()?;
        if matches.next().is_some() {
            return None;
        }
        if self
            .owner
            .scope_bindings
            .iter()
            .filter(|binding| binding.name == id.name)
            .count()
            != 1
        {
            return None;
        }
        Some(TypeDeclarationContract {
            kind: declaration.kind,
            body: TypeContractInput {
                expression: &declaration.body,
                text: ContractText {
                    source: &self.owner.source,
                    start: self.owner.block_span.start,
                },
            },
            extends: &declaration.extends,
            binders: declaration
                .parameters
                .as_ref()
                .map_or(&[], |parameters| parameters.names.as_slice()),
        })
    }
}
