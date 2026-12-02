//! Module identities and lexical bindings for externally resolved public types.
//!
//! This store supplements the compatibility resolver's flat name maps. A name
//! resolves only through its declaring module's bindings and actual exports.

mod emits;
mod props;
pub use emits::ScopedTypeEvents;
pub use props::{ScopedTypeProperties, ScopedTypeProperty};
#[cfg(test)]
mod tests;

#[expect(
    clippy::disallowed_types,
    reason = "worlds share immutable resolved dependency modules by Arc instead of cloning them per component"
)]
use std::sync::Arc;
use vize_carton::{CompactString, FxHashMap};
pub use vize_l2::analysis::type_world::{
    TypeDeclaration, TypeDeclarationId, TypeDeclarationKind, TypeExportBinding, TypeImport,
    TypeLookup, TypeModule, TypeModuleReference, UnknownTypeReason, UnknownTypeReference,
};

#[derive(Debug, Clone, Default)]
pub struct ResolvedTypeWorld {
    pub root_module: CompactString,
    /// The root module is private to this world; dependency modules are the
    /// resolved facts every world built from the same source snapshot shares.
    #[expect(
        clippy::disallowed_types,
        reason = "dependency modules are shared across the worlds of one source snapshot"
    )]
    pub modules: FxHashMap<CompactString, Arc<TypeModule>>,
}

impl ResolvedTypeWorld {
    /// Resolve through the neutral row view without publishing native
    /// original-program or completeness authority for these mutable rows.
    pub fn resolve(&self, module: &str, name: &str) -> TypeLookup {
        vize_l2::analysis::type_world::resolve(self, module, name)
    }

    pub fn resolve_import(&self, module: &str, specifier: &str, name: &str) -> TypeLookup {
        vize_l2::analysis::type_world::resolve_import(self, module, specifier, name)
    }

    pub fn declaration(&self, id: &TypeDeclarationId) -> Option<&TypeDeclaration> {
        self.modules.get(&id.module)?.declarations.get(&id.name)
    }

    /// Keep every authored type declaration part observable even when semantic
    /// declaration merging is unsupported. Runtime implementation text is absent.
    pub fn unknown_contract(&self, reference: &UnknownTypeReference) -> Option<&[CompactString]> {
        self.modules
            .get(&reference.module)?
            .unsupported_contracts
            .get(&reference.name)
            .map(Vec::as_slice)
    }
}

impl vize_l2::analysis::type_world::TypeModules for ResolvedTypeWorld {
    fn module(&self, identity: &str) -> Option<&TypeModule> {
        self.modules.get(identity).map(|module| module.as_ref())
    }
}

impl std::fmt::Debug for super::TypeResolver {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // Keep the compatibility analysis dump stable when an authoritative
        // public-type world is attached. The world has its own Debug view.
        formatter
            .debug_struct("TypeResolver")
            .field("definitions", &self.definitions)
            .finish()
    }
}
