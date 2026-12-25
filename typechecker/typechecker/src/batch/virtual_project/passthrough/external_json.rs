//! Relative JSON imports that climb above the app root.

use std::path::Path;

use vize_carton::{String as CompactString, ToCompactString};

use super::{is_json_specifier, is_relative_specifier, normalize_existing_path};

/// A relative import climbing above the app root cannot reach the JSON
/// mirrored under `__vize_external__` with its original spelling. External
/// importers already preserve their relative layout within that subtree.
pub(in crate::batch) fn rewrite_external_json_import(
    specifier: &str,
    source_dir: Option<&Path>,
    (project_root, virtual_root): (&Path, &Path),
) -> Option<CompactString> {
    if !is_relative_specifier(specifier) || !is_json_specifier(specifier) {
        return None;
    }
    let dir = source_dir?;
    if !dir.starts_with(project_root) {
        return None;
    }
    let target = vize_carton::typescript_ownership::join_specifier(dir, specifier);
    if !target.is_file() {
        return None;
    }
    let original = normalize_existing_path(&target, None);
    if original.starts_with(project_root) {
        return None;
    }
    let mirrored =
        super::super::external_mirror::external_mirror_path(virtual_root, &original).ok()?;
    let path = mirrored.to_str()?;
    #[cfg(windows)]
    let path = path.replace('\\', "/");
    Some(path.to_compact_string())
}
