use std::path::{Path, PathBuf};

use super::{ProjectModel, ProjectRootMarkers, RootMarkers, choose_root};

// Independent transcription of Maestro's selection loop at 6a2a146153c61dcc8aeb12f8a1938272598d0800.
// The host's observers and cache stay outside both decision functions.
fn document_before<'a>(
    source: &'a Path,
    workspace: &'a Path,
    mut read: impl FnMut(&Path) -> ProjectRootMarkers,
) -> &'a Path {
    let mut directory = source.parent().unwrap_or(workspace);
    let mut package_root = None;
    let mut vite_root = None;
    while directory.starts_with(workspace) {
        let markers = read(directory);
        if markers.typescript {
            if package_root.is_some()
                && let Some(vite_root) = vite_root
            {
                return vite_root;
            }
            return directory;
        }
        if vite_root.is_none() && package_root.is_none() && markers.vite {
            vite_root = Some(directory);
        }
        if package_root.is_none() && markers.package {
            package_root = Some(directory);
        }
        if directory == workspace {
            break;
        }
        let Some(parent) = directory.parent() else {
            break;
        };
        directory = parent;
    }
    vite_root.or(package_root).unwrap_or(workspace)
}

#[test]
fn every_four_directory_marker_state_preserves_root_and_observation_order() {
    let workspace = Path::new("/workspace");
    let directories = [
        Path::new("/workspace/a/b/c"),
        Path::new("/workspace/a/b"),
        Path::new("/workspace/a"),
        workspace,
    ];
    for encoded in 0_u32..4096 {
        let facts: [ProjectRootMarkers; 4] = std::array::from_fn(|index| {
            let bits = encoded >> (index * 3);
            ProjectRootMarkers {
                package: bits & 1 != 0,
                vite: bits & 2 != 0,
                typescript: bits & 4 != 0,
            }
        });
        for source in [
            Path::new("/workspace/a/b/c/File.vue"),
            Path::new("/workspace/Root.vue"),
            Path::new("/outside/File.vue"),
            Path::new("relative.vue"),
            workspace,
        ] {
            let lookup = |directory: &Path| {
                directories
                    .iter()
                    .position(|candidate| *candidate == directory)
                    .map_or_else(ProjectRootMarkers::default, |index| facts[index])
            };
            let mut before_trace = Vec::new();
            let before = document_before(source, workspace, |directory| {
                before_trace.push(directory.to_path_buf());
                lookup(directory)
            });
            let mut after_trace = Vec::new();
            let after = ProjectModel::source_root_from_markers(source, workspace, |directory| {
                after_trace.push(directory.to_path_buf());
                lookup(directory)
            });
            assert_eq!(after, before, "marker state {encoded}, source {source:?}");
            assert_eq!(
                after_trace, before_trace,
                "marker state {encoded}, source {source:?}"
            );
        }
    }
}

#[test]
fn a_source_without_a_parent_still_observes_the_workspace_once() {
    let workspace = Path::new("/workspace");
    for source in [Path::new(""), Path::new("/")] {
        for typescript in [false, true] {
            let mut observed = Vec::new();
            let selected = ProjectModel::source_root_from_markers(source, workspace, |directory| {
                observed.push(directory.to_path_buf());
                ProjectRootMarkers {
                    typescript,
                    ..Default::default()
                }
            });
            assert_eq!(selected, workspace);
            assert_eq!(observed, vec![workspace.to_path_buf()]);
        }
    }
}

fn configuration_before(
    mut current: Option<&Path>,
    boundary: Option<&Path>,
    mut read: impl FnMut(&Path) -> Option<PathBuf>,
) -> Option<PathBuf> {
    while let Some(directory) =
        current.filter(|directory| boundary.is_none_or(|boundary| directory.starts_with(boundary)))
    {
        if let Some(config) = read(directory) {
            return Some(config);
        }
        if boundary == Some(directory) {
            break;
        }
        current = directory.parent();
    }
    None
}

#[test]
fn conventional_configuration_payload_and_trace_keep_their_distinct_policy() {
    let directories = [
        Path::new("/workspace/a/b/c"),
        Path::new("/workspace/a/b"),
        Path::new("/workspace/a"),
        Path::new("/workspace"),
    ];
    for encoded in 0_u32..81 {
        for boundary in [None, Some(directories[3]), Some(Path::new("/outside"))] {
            let lookup = |directory: &Path| {
                let index = directories
                    .iter()
                    .position(|candidate| *candidate == directory)?;
                match encoded / 3_u32.pow(index as u32) % 3 {
                    1 => Some(directory.join("tsconfig.json")),
                    2 => Some(directory.join("jsconfig.json")),
                    _ => None,
                }
            };
            let mut before_trace = Vec::new();
            let before = configuration_before(Some(directories[0]), boundary, |directory| {
                before_trace.push(directory.to_path_buf());
                lookup(directory)
            });
            let mut after_trace = Vec::new();
            let after = choose_root(Some(directories[0]), boundary, |directory| {
                after_trace.push(directory.to_path_buf());
                RootMarkers {
                    package: false,
                    vite: false,
                    configuration: lookup(directory),
                }
            })
            .and_then(|choice| choice.configuration);
            assert_eq!(after, before, "configuration state {encoded}");
            assert_eq!(after_trace, before_trace, "configuration state {encoded}");
        }
    }
}
