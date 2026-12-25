//! Shared `tsconfig.json` `paths` reading for editor features (#3915, #3917).
//!
//! Anchoring matches the compiler's rule: the nearest `tsconfig.json` governs;
//! when it is a solution-style shell, the referenced project that owns the
//! source governs instead (#13090). A source no single referenced project
//! owns keeps the shell's own `paths`, then the first referenced project that
//! declares some. `extends` merges the way TypeScript merges it: a
//! later config replaces `paths` and `baseUrl` wholesale, and relative `paths`
//! targets resolve against the effective `baseUrl` when any config in the
//! chain declares one, otherwise against the directory of the config that
//! declared the winning `paths` map. Comment stripping is string-aware — every
//! `paths` pattern contains `/*` (`"@/*"`), so a stripper that ignores string
//! state destroys exactly the value these features need.
#![expect(
    clippy::disallowed_types,
    reason = "tower-lsp lsp_types take std String/HashMap values, built with to_string/format!"
)]

mod load;
use load::{inherited_paths, referenced_configs};
mod ownership;

use std::path::{Path, PathBuf};

use vize_shared_lib::config::discovery::find_project_config;

/// The effective `paths` map for `source_path`: the directory targets resolve
/// against (`compilerOptions.baseUrl` when set, otherwise the declaring
/// config's own directory), and the (pattern, target) pairs spelled as written.
pub(crate) struct ProjectPaths {
    pub(crate) anchor: PathBuf,
    pub(crate) entries: Vec<(std::string::String, std::string::String)>,
}

pub(crate) fn project_paths(source_path: &Path) -> Option<ProjectPaths> {
    let shell = match find_project_config(source_path.parent()?, None, &["tsconfig.json"], |path| {
        Ok::<_, core::convert::Infallible>(path.is_file())
    }) {
        Ok(selected) => selected?,
        Err(never) => match never {},
    };
    if let Some(owner) = ownership::owning_reference(&shell, source_path) {
        return paths_of(&owner, &mut Vec::new());
    }
    let mut stack = Vec::new();
    if let Some(paths) = paths_of(&shell, &mut stack) {
        return Some(paths);
    }
    referenced_configs(&shell)
        .into_iter()
        .find_map(|referenced| paths_of(&referenced, &mut Vec::new()))
}

/// `paths` and `baseUrl` after an `extends` merge. Each anchor directory is
/// the config whose declaration survived, not the file that was asked for.
struct InheritedPaths {
    paths_dir: Option<PathBuf>,
    entries: Vec<(std::string::String, std::string::String)>,
    base_url_dir: Option<PathBuf>,
    base_url: Option<std::string::String>,
}

fn paths_of(config_path: &Path, stack: &mut Vec<PathBuf>) -> Option<ProjectPaths> {
    let inherited = inherited_paths(config_path, stack)?;
    if inherited.entries.is_empty() {
        return None;
    }
    // A relative target is resolved against the effective `baseUrl` when one
    // survived the merge, and against the winning `paths` map's directory
    // otherwise. Targets stay spelled as written; callers join them to `anchor`.
    let anchor = match (&inherited.base_url, &inherited.base_url_dir) {
        (Some(base_url), Some(dir)) => dir.join(base_url),
        _ => inherited.paths_dir?,
    };
    Some(ProjectPaths {
        anchor,
        entries: inherited.entries,
    })
}

#[cfg(test)]
mod tests;
