//! A file-relative triple-slash types entry is relative to the declaring
//! file, not a package name to look up from the project tsconfig.

use std::path::{Path, PathBuf};

use super::{NODE_MODULES_DIR, is_declaration_file, normalize_input_path, path_has_component};

pub(super) fn declaration(
    base: &Path,
    reference: &str,
    project_root: Option<&Path>,
) -> Option<PathBuf> {
    let spelled = base.join(reference);
    // An extensionless type reference probes .d.ts (not .d.mts or .d.cts).
    // Resolve declaration file entries only: a directory/package can have its
    // own resolution rules and is not necessarily backed by an index.d.ts.
    let file = if is_declaration_file(&spelled) {
        spelled
    } else if spelled.extension().is_none() {
        spelled.with_added_extension("d.ts")
    } else {
        return None;
    };
    if !file.is_file() {
        return None;
    }
    let resolved = normalize_input_path(&file);
    // Installed dependencies may live above a package tsconfig in a monorepo.
    // A symlink alone must not turn a local file into an installed one.
    (project_root.is_none_or(|root| resolved.starts_with(root))
        || (path_has_component(&file, NODE_MODULES_DIR)
            && path_has_component(&resolved, NODE_MODULES_DIR)))
    .then_some(resolved)
}
