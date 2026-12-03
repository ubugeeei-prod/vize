//! Neutral lookup and structural props/events consume the retained facts.
//! No AST node kind, source regex, public-map sidecar or string parser occurs.
use super::{NativeTypeQuery, NativeTypeQueryError, NativeTypeWorld, OriginalDependency};
use vize_carton::CompactString;
use vize_l0::Span;
use vize_l2::analysis::{
    type_contracts::{
        ContractText, ScopedTypeEvents, ScopedTypeProperties, TypeContractInput, TypeContractWorld,
        TypeDeclarationContract, TypeDeclarationSyntax, TypeScopeBinding, TypeScopeBindingKind,
        resolve_declaration_events, resolve_declaration_properties,
    },
    type_world::{
        self, TypeDeclarationId, TypeLookup, TypeModule, TypeModules, UnknownTypeReason,
        UnknownTypeReference,
    },
};

#[derive(Clone, Copy)]
struct Block<'t> {
    text: ContractText<'t>,
    declarations: &'t [TypeDeclarationSyntax],
    bindings: &'t [TypeScopeBinding],
    issues: &'t [Span],
}
impl<'s, 'o, 'r, 'a> NativeTypeWorld<'s, 'o, 'r, 'a> {
    pub fn resolve(&self, module: &str, name: &str) -> TypeLookup {
        <Self as TypeContractWorld>::resolve(self, module, name)
    }
    pub fn resolve_import(&self, module: &str, specifier: &str, name: &str) -> TypeLookup {
        <Self as TypeContractWorld>::resolve_import(self, module, specifier, name)
    }
    pub fn query<'w>(
        &'w self,
        module: &str,
        name: &str,
    ) -> Result<NativeTypeQuery<'w, 's, 'o, 'r, 'a>, TypeLookup> {
        match self.resolve(module, name) {
            TypeLookup::Found(declaration) => Ok(NativeTypeQuery {
                world: self,
                declaration,
            }),
            unknown => Err(unknown),
        }
    }
    pub fn properties(
        &self,
        query: &NativeTypeQuery<'_, 's, 'o, 'r, 'a>,
    ) -> Result<ScopedTypeProperties, NativeTypeQueryError> {
        if !core::ptr::eq(self, query.world) {
            return Err(NativeTypeQueryError::ForeignWorld);
        }
        Ok(resolve_declaration_properties(self, &query.declaration))
    }
    pub fn events(
        &self,
        query: &NativeTypeQuery<'_, 's, 'o, 'r, 'a>,
    ) -> Result<ScopedTypeEvents, NativeTypeQueryError> {
        if !core::ptr::eq(self, query.world) {
            return Err(NativeTypeQueryError::ForeignWorld);
        }
        Ok(resolve_declaration_events(self, &query.declaration))
    }
    fn each_block<'t>(&'t self, module: &str, mut visit: impl FnMut(Block<'t>)) {
        if module == self.root_identity {
            for block in self.root.blocks() {
                if let Some(source) = block.text(block.block().span()) {
                    visit(Block {
                        text: ContractText {
                            source,
                            start: block.block().span().start,
                        },
                        declarations: block.declarations(),
                        bindings: block.scope_bindings(),
                        issues: block.scope_issues(),
                    });
                }
            }
        } else if let Some(dependency) = self.dependencies.get(module) {
            match &dependency.original {
                OriginalDependency::Script {
                    facts: Ok(facts), ..
                } => {
                    if let Some(source) = facts.text(facts.block_span()) {
                        visit(Block {
                            text: ContractText {
                                source,
                                start: facts.block_span().start,
                            },
                            declarations: facts.declarations(),
                            bindings: facts.scope_bindings(),
                            issues: facts.scope_issues(),
                        });
                    }
                }
                OriginalDependency::Sfc {
                    facts: Ok(facts), ..
                } => {
                    for block in facts.blocks() {
                        if let Some(source) = block.text(block.block().span()) {
                            visit(Block {
                                text: ContractText {
                                    source,
                                    start: block.block().span().start,
                                },
                                declarations: block.declarations(),
                                bindings: block.scope_bindings(),
                                issues: block.scope_issues(),
                            });
                        }
                    }
                }
                _ => {}
            }
        }
    }
    fn scoped_unbound(&self, module: &str, name: &str, unbound: TypeLookup) -> TypeLookup {
        let mut bound = false;
        let mut unsupported_scope = false;
        self.each_block(module, |block| {
            bound |= block.bindings.iter().any(|binding| binding.name == name);
            unsupported_scope |= !block.issues.is_empty();
        });
        // An actually observed unsupported global/ambient module scope in a
        // loaded dependency also prevents proving a global utility unshadowed.
        self.each_block(&self.root_identity, |block| {
            unsupported_scope |= !block.issues.is_empty()
        });
        for identity in self.dependencies.keys() {
            self.each_block(identity, |block| {
                unsupported_scope |= !block.issues.is_empty()
            });
        }
        if bound || unsupported_scope {
            TypeLookup::Unknown(UnknownTypeReference {
                module: CompactString::new(module),
                name: CompactString::new(name),
                reason: UnknownTypeReason::UnsupportedDeclaration,
            })
        } else {
            unbound
        }
    }
    fn scoped_found(&self, resolved: TypeLookup) -> TypeLookup {
        if let TypeLookup::Found(id) = &resolved {
            let mut bindings = 0;
            self.each_block(&id.module, |block| {
                bindings += block
                    .bindings
                    .iter()
                    .filter(|binding| binding.name == id.name)
                    .count();
            });
            if bindings != 1 {
                return TypeLookup::Unknown(UnknownTypeReference {
                    module: id.module.clone(),
                    name: id.name.clone(),
                    reason: UnknownTypeReason::UnsupportedDeclaration,
                });
            }
        }
        resolved
    }
}
impl TypeModules for NativeTypeWorld<'_, '_, '_, '_> {
    fn module(&self, identity: &str) -> Option<&TypeModule> {
        if identity == self.root_identity {
            Some(&self.root_rows)
        } else {
            self.dependencies
                .get(identity)
                .map(|dependency| dependency.rows.as_ref())
        }
    }
    fn lexical_refusal(&self, identity: &str, binding: &str) -> Option<UnknownTypeReason> {
        let mut count = 0;
        let mut unsupported = false;
        self.each_block(identity, |block| {
            for original in block
                .bindings
                .iter()
                .filter(|original| original.name == binding)
            {
                count += 1;
                unsupported |= !matches!(
                    original.kind,
                    TypeScopeBindingKind::Alias
                        | TypeScopeBindingKind::Interface
                        | TypeScopeBindingKind::Import { .. }
                );
            }
        });
        (count > 1 || unsupported).then_some(UnknownTypeReason::UnsupportedDeclaration)
    }
}
impl TypeContractWorld for NativeTypeWorld<'_, '_, '_, '_> {
    fn resolve(&self, module: &str, name: &str) -> TypeLookup {
        let resolved = type_world::resolve(self, module, name);
        if matches!(&resolved, TypeLookup::Unknown(unknown) if unknown.reason == UnknownTypeReason::Unbound)
        {
            self.scoped_unbound(module, name, resolved)
        } else {
            self.scoped_found(resolved)
        }
    }
    fn resolve_import(&self, module: &str, specifier: &str, name: &str) -> TypeLookup {
        self.scoped_found(type_world::resolve_import(self, module, specifier, name))
    }
    fn declaration(&self, id: &TypeDeclarationId) -> Option<TypeDeclarationContract<'_>> {
        let mut result = None;
        let mut duplicate = false;
        let mut bindings = 0;
        self.each_block(&id.module, |block| {
            bindings += block
                .bindings
                .iter()
                .filter(|binding| binding.name == id.name)
                .count();
            for declaration in block
                .declarations
                .iter()
                .filter(|declaration| declaration.name == id.name)
            {
                if result.is_some() {
                    duplicate = true;
                }
                result = Some(TypeDeclarationContract {
                    kind: declaration.kind,
                    body: TypeContractInput {
                        expression: &declaration.body,
                        text: block.text,
                    },
                    extends: &declaration.extends,
                    binders: declaration
                        .parameters
                        .as_ref()
                        .map_or(&[], |parameters| parameters.names.as_slice()),
                });
            }
        });
        if duplicate || bindings != 1 {
            None
        } else {
            result
        }
    }
}
