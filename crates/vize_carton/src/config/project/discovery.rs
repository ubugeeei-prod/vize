//! Fresh, bounded project configuration discovery for command and editor owners.

use std::path::{Path, PathBuf};

use super::ProjectModel;

impl ProjectModel {
    /// Conventional command configuration, with TypeScript before JavaScript.
    /// Keep existence checking here: the command reports an invalid selected
    /// path later rather than silently selecting a different project.
    #[inline]
    pub fn config_path_in(directory: &Path) -> Option<PathBuf> {
        ["tsconfig.json", "jsconfig.json"]
            .into_iter()
            .map(|name| directory.join(name))
            .find(|candidate| candidate.exists())
    }

    /// Select the nearest conventional configuration, optionally stopping at
    /// an inclusive ownership boundary. Paths retain their authored spelling.
    /// Every call observes the filesystem anew; no directory or miss is cached.
    #[inline]
    pub fn nearest_config_path(path: &Path, boundary: Option<&Path>) -> Option<PathBuf> {
        nearest(path, boundary, Self::config_path_in)
    }

    /// Configuration whose identity keys the existing editor session cache.
    /// That cache intentionally selects only real TypeScript configuration
    /// files and retains the root shell path when none exists.
    #[inline]
    pub fn session_tsconfig_path(source: &Path, project_root: &Path) -> PathBuf {
        nearest(source, Some(project_root), |directory| {
            let candidate = directory.join("tsconfig.json");
            candidate.is_file().then_some(candidate)
        })
        .unwrap_or_else(|| project_root.join("tsconfig.json"))
    }
}

#[inline]
fn nearest(
    path: &Path,
    boundary: Option<&Path>,
    select: impl Fn(&Path) -> Option<PathBuf>,
) -> Option<PathBuf> {
    let mut current = if path.is_dir() {
        Some(path)
    } else {
        path.parent()
    };
    while let Some(directory) =
        current.filter(|directory| boundary.is_none_or(|boundary| directory.starts_with(boundary)))
    {
        if let Some(config) = select(directory) {
            return Some(config);
        }
        if boundary == Some(directory) {
            break;
        }
        current = directory.parent();
    }
    None
}

#[cfg(test)]
mod tests;
