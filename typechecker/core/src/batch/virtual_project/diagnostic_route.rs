//! Which registered sources need the project session, read from their projections.

use std::path::Path;

use super::VirtualProject;

pub(in crate::batch) use vize_typechecker_projector::diagnostic_route::DiagnosticRoute;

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
