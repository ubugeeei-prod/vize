//! Producer-owned diagnostic completeness, outside the public virtual-file DTO.

use std::path::Path;

use super::VirtualProject;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(in crate::batch) enum DiagnosticRoute {
    #[default]
    NativeCliAllowed,
    /// This projection deliberately retains known-invalid syntax. The native
    /// CLI cannot complete its semantic phase; use the same-config session.
    ProjectSessionRequired,
    /// The authored JSX did not parse and Vize reported why. TypeScript reads
    /// it as plain TypeScript, so its diagnostics only follow from that error.
    UnparsedSource,
}

impl VirtualProject {
    pub(in crate::batch) fn requires_project_session(&self) -> bool {
        // Source ownership already handles replacement/removal and canonical
        // aliases. Derive the route from that live metadata instead of keeping
        // a second invalidation-sensitive cache or reparsing generated text.
        self.source_artifacts
            .values()
            .any(|artifacts| artifacts.diagnostic_route != DiagnosticRoute::NativeCliAllowed)
    }

    /// Whether `virtual_path` is the projection of a source that did not parse.
    pub(super) fn is_unparsed_source(&self, virtual_path: &Path) -> bool {
        self.virtual_files
            .get(virtual_path)
            .and_then(|file| self.source_artifacts.get(&file.original_path))
            .is_some_and(|artifacts| artifacts.diagnostic_route == DiagnosticRoute::UnparsedSource)
    }
}

#[cfg(test)]
mod tests;
