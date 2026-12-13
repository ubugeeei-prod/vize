//! Keep an opaque imported slot payload bound to the same package at its use site.
#[cfg(test)]
mod tests;

use std::path::Path;
use std::sync::Arc;
use vize_carton::FxHashSet;
use vize_croquis::types::ResolvedTypeWorld;
use vize_croquis::types::world::TypeModuleReference;

use super::super::TypeSourceSnapshot;
use super::path_key;

pub(super) fn retain_root_slot_imports(
    world: &mut ResolvedTypeWorld,
    sources: &TypeSourceSnapshot,
) {
    let Some(root) = world.modules.get(&world.root_module) else {
        return;
    };
    // A payload declared in another module can only use a package import
    // from the component if both resolve to the same declaration entry.
    let packages: FxHashSet<_> = world
        .modules
        .values()
        .flat_map(|module| module.imports.values())
        .filter(|binding| binding.exported.is_some() && binding.target.module.is_some())
        .map(|binding| &binding.target.specifier)
        .filter(|name| !name.starts_with(['.', '/']) && !root.direct_imports.contains_key(*name))
        .collect();
    let mut imports = Vec::new();
    for name in packages {
        if root
            .imports
            .values()
            .any(|binding| binding.target.specifier == *name)
        {
            continue;
        }
        if let Some(path) =
            sources.resolve_import_from_identity(Path::new(world.root_module.as_str()), name)
        {
            imports.push((
                name.clone(),
                TypeModuleReference {
                    specifier: name.clone(),
                    module: Some(path_key(&path)),
                },
            ));
        }
    }
    if !imports.is_empty()
        && let Some(root) = world.modules.get_mut(&world.root_module)
    {
        Arc::make_mut(root).direct_imports.extend(imports);
    }
}
