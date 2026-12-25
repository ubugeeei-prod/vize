//! Keep opaque slot payloads bound to the same packages at their use site.
#[cfg(test)]
mod tests;

use std::path::Path;
use std::sync::Arc;
use vize_carton::FxHashSet;
use vize_semantic::types::ResolvedTypeWorld;
use vize_semantic::types::world::TypeModuleReference;

use super::super::TypeSourceSnapshot;
use super::path_key;

pub(super) fn retain_root_slot_import_identities(
    world: &mut ResolvedTypeWorld,
    sources: &TypeSourceSnapshot,
) {
    let Some(root) = world.modules.get(&world.root_module) else {
        return;
    };
    let mut specifiers = FxHashSet::default();
    for module in world.modules.values() {
        for binding in module.imports.values() {
            let specifier = binding.target.specifier.as_str();
            if binding.target.module.is_some()
                && !specifier.is_empty()
                && !specifier.starts_with(['.', '/'])
                && specifier
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || b"@/_$.-+~".contains(&byte))
                && !root.direct_imports.contains_key(specifier)
                && !root
                    .imports
                    .values()
                    .any(|item| item.target.specifier == specifier)
            {
                specifiers.insert(binding.target.specifier.clone());
            }
        }
    }
    for specifier in specifiers {
        // Resolve from this root through the same immutable snapshot. The
        // renderer compares the owner's target before using this spelling.
        let Some(path) =
            sources.resolve_import_from_identity(Path::new(world.root_module.as_str()), &specifier)
        else {
            continue;
        };
        let Some(root) = world.modules.get_mut(&world.root_module) else {
            return;
        };
        Arc::make_mut(root).direct_imports.insert(
            specifier.clone(),
            TypeModuleReference {
                specifier,
                module: Some(path_key(&path)),
            },
        );
    }
}
