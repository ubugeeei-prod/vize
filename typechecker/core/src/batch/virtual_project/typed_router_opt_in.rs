//! Whether the registered project opts into Vue Router's typed pages, and what
//! its files import from them.

use std::path::{Path, PathBuf};

use serde_json::{Map, Value};
use vize_typechecker_projector::typed_router::{
    configured_root_with, provider, root_from_compiler_options,
};

use super::VirtualProject;

/// Refresh the opt-in and its route-props admission. An admitted editor
/// snapshot owns both; otherwise the live compiler options decide.
#[expect(clippy::disallowed_types, reason = "serde_json keys are std strings")]
pub(super) fn refresh(
    project: &mut VirtualProject,
    options: Option<&Map<std::string::String, Value>>,
    tsconfig: Option<&Path>,
) {
    project.typed_router.root = configured_root(project, options, tsconfig);
    project.typed_router.route_props = project.typed_router.root.is_some()
        && project.compiler_configuration.as_ref().map_or_else(
            || {
                let Ok(compiler) = project.load_compiler_options(tsconfig) else {
                    return false;
                };
                let directory = tsconfig
                    .and_then(Path::parent)
                    .unwrap_or(&project.project_root);
                provider::admits_route_props(directory, &compiler, &Default::default())
            },
            |snapshot| snapshot.typed_router_route_props(),
        );
}

#[expect(clippy::disallowed_types, reason = "serde_json keys are std strings")]
fn configured_root(
    project: &VirtualProject,
    options: Option<&Map<std::string::String, Value>>,
    tsconfig: Option<&Path>,
) -> Option<PathBuf> {
    configured_root_with(&project.project_root, options, || {
        let compiler = project.load_compiler_options(tsconfig).ok()?;
        root_from_compiler_options(&project.project_root, &compiler)
    })
}

impl VirtualProject {
    /// An implicit generated import can expose globals absent from the authored
    /// dependency scanner. Keep unrelated components in the same native program.
    pub(crate) fn has_typed_router_imports(&self) -> bool {
        !self.typed_router.import_files.is_empty()
    }
}

#[cfg(test)]
mod config_tests;
#[cfg(test)]
mod route_props_tests;
