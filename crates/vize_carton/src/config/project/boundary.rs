//! Project-root decisions over facts supplied by their existing host observers.

use std::path::Path;

use super::ProjectModel;

/// Root markers observed by the document host, without prescribing how their
/// presence is read, cached, counted, or invalidated.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct ProjectRootMarkers {
    pub package: bool,
    pub vite: bool,
    pub typescript: bool,
}

pub(super) struct RootMarkers<T> {
    pub package: bool,
    pub vite: bool,
    pub configuration: Option<T>,
}

pub(super) struct RootChoice<'a, T> {
    pub root: &'a Path,
    pub configuration: Option<T>,
}

impl ProjectModel {
    /// Select one document's root below its registered workspace. The caller
    /// retains filesystem spelling, marker observation and invalidation.
    #[inline]
    pub fn source_root_from_markers<'a>(
        source: &'a Path,
        workspace: &'a Path,
        mut read: impl FnMut(&Path) -> ProjectRootMarkers,
    ) -> &'a Path {
        choose_root(
            Some(source.parent().unwrap_or(workspace)),
            Some(workspace),
            |directory| {
                let markers = read(directory);
                RootMarkers {
                    package: markers.package,
                    vite: markers.vite,
                    configuration: markers.typescript.then_some(()),
                }
            },
        )
        .map_or(workspace, |choice| choice.root)
    }
}

/// A conventional configuration normally owns its directory. A nearer Vite
/// scope inside a nearer package boundary keeps its existing document owner.
/// Command discovery supplies configuration facts alone; marker discovery can
/// retain its package/Vite fallback. Both use the same inclusive ancestor walk.
#[inline]
pub(super) fn choose_root<'a, T>(
    mut current: Option<&'a Path>,
    boundary: Option<&Path>,
    mut read: impl FnMut(&Path) -> RootMarkers<T>,
) -> Option<RootChoice<'a, T>> {
    let mut package_root = None;
    let mut vite_root = None;
    while let Some(directory) =
        current.filter(|directory| boundary.is_none_or(|boundary| directory.starts_with(boundary)))
    {
        let markers = read(directory);
        if let Some(configuration) = markers.configuration {
            if package_root.is_some()
                && let Some(root) = vite_root
            {
                return Some(RootChoice {
                    root,
                    configuration: None,
                });
            }
            return Some(RootChoice {
                root: directory,
                configuration: Some(configuration),
            });
        }
        if vite_root.is_none() && package_root.is_none() && markers.vite {
            vite_root = Some(directory);
        }
        if package_root.is_none() && markers.package {
            package_root = Some(directory);
        }
        if boundary == Some(directory) {
            break;
        }
        current = directory.parent();
    }
    vite_root.or(package_root).map(|root| RootChoice {
        root,
        configuration: None,
    })
}

#[cfg(test)]
mod tests;
