//! Existing public string-query compatibility at the owning grammar boundary.
//!
//! These functions accept mutable public rows by immutable borrow on every
//! call. They preserve the old expression/parameter reparsing and partial
//! result behavior; they create no original Program, native query receipt,
//! cache sidecar or native completeness authority. The actual original-owner
//! type queries remain a distinct entry in `script_type_world`.
mod events;
mod props;
use vize_l2::analysis::{
    type_contracts::{ScopedTypeEvents, ScopedTypeProperties},
    type_world::{self, TypeDeclaration, TypeDeclarationId, TypeLookup, TypeModules},
};

struct CompatibilityWorld<'w, W> {
    world: &'w W,
    root_module: &'w str,
}
impl<W: TypeModules> CompatibilityWorld<'_, W> {
    fn resolve(&self, module: &str, name: &str) -> TypeLookup {
        type_world::resolve(self.world, module, name)
    }
    fn resolve_import(&self, module: &str, specifier: &str, name: &str) -> TypeLookup {
        type_world::resolve_import(self.world, module, specifier, name)
    }
    fn declaration(&self, id: &TypeDeclarationId) -> Option<&TypeDeclaration> {
        self.world.module(&id.module)?.declarations.get(&id.name)
    }
}
pub fn resolve_properties(
    world: &impl TypeModules,
    root_module: &str,
    expression: &str,
) -> ScopedTypeProperties {
    CompatibilityWorld { world, root_module }.resolve_properties(expression)
}
pub fn resolve_events(
    world: &impl TypeModules,
    root_module: &str,
    expression: &str,
) -> ScopedTypeEvents {
    CompatibilityWorld { world, root_module }.resolve_events(expression)
}
