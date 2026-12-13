//! Keep an opaque Vue slot payload bound to the same package at its use site.
#[cfg(test)]
mod tests;

use std::path::Path;
use std::sync::Arc;
use vize_croquis::types::ResolvedTypeWorld;
use vize_croquis::types::world::TypeModuleReference;

use super::super::TypeSourceSnapshot;
use super::path_key;

pub(super) fn retain_root_vue_identity(
    world: &mut ResolvedTypeWorld,
    sources: &TypeSourceSnapshot,
) {
    let Some(root) = world.modules.get(&world.root_module) else {
        return;
    };
    if root.direct_imports.contains_key("vue")
        || root
            .imports
            .values()
            .any(|binding| binding.target.specifier == "vue")
        || !world.modules.values().any(|module| {
            module
                .imports
                .values()
                .any(|binding| binding.target.specifier == "vue" && binding.target.module.is_some())
        })
    {
        return;
    }
    // Resolve from the root's identity through this same immutable snapshot.
    // Do not follow another dependency graph or mutate shared dependency facts.
    let Some(path) =
        sources.resolve_import_from_identity(Path::new(world.root_module.as_str()), "vue")
    else {
        return;
    };
    let Some(root) = world.modules.get_mut(&world.root_module) else {
        return;
    };
    Arc::make_mut(root).direct_imports.insert(
        "vue".into(),
        TypeModuleReference {
            specifier: "vue".into(),
            module: Some(path_key(&path)),
        },
    );
}
