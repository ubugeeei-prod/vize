//! Where the generated project keeps a package that an importer resolves.
//!
//! TypeScript follows an installed link to the real package folder and gives
//! every importer one module identity. The generated project does the same for
//! a workspace package whose sources it already generates: the importer's
//! `node_modules` entry is a link to that one generated folder. Any package for
//! which this is not certain keeps a copy below its importer.

use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

use super::VirtualProject;
use super::canonical_paths::canonical_path;

/// Whether this project may link packages at all.
#[derive(Default)]
pub(super) struct PackagePlacement {
    requested: bool,
    /// `preserveSymlinks` gives every importer its own module identity, which
    /// only a copy per importer reproduces.
    preserves_symlinks: bool,
    creates_links: OnceLock<bool>,
}

impl PackagePlacement {
    pub(super) fn request_links(&mut self) {
        self.requested = true;
    }

    pub(super) fn set_preserves_symlinks(&mut self, preserves: bool) {
        self.preserves_symlinks = preserves;
    }

    fn links(&self, virtual_root: &Path) -> bool {
        self.requested
            && !self.preserves_symlinks
            && *self.creates_links.get_or_init(|| {
                crate::batch::runtime_deps::can_link_directories_below(virtual_root)
            })
    }

    #[cfg(test)]
    pub(super) fn deny_links(&mut self) {
        self.creates_links = OnceLock::from(false);
    }
}

impl VirtualProject {
    /// Give workspace packages one generated folder, as TypeScript does. The
    /// caller checks the project once and does not emit declarations.
    pub(crate) fn link_workspace_packages(&mut self) {
        self.package_placement.request_links();
    }

    /// The generated folder of the package, when a link to it is what
    /// TypeScript resolves: a workspace package inside the project, installed
    /// through a link to its real folder.
    pub(super) fn linked_package_root(&self, route: &crate::PackageRoute) -> Option<PathBuf> {
        if !route.workspace_source || !self.package_placement.links(&self.virtual_root) {
            return None;
        }
        let root = canonical_path(&route.package_root);
        let relative = root.strip_prefix(&self.project_root).ok()?;
        let is_member = relative.components().next().is_some()
            && relative.components().all(
                |component| matches!(component, Component::Normal(name) if name != "node_modules"),
            );
        (is_member
            && canonical_path(&route.package_link_root) == root
            && canonical_path(&route.manifest_path) == root.join("package.json"))
        .then(|| self.virtual_root.join(relative))
    }

    /// Whether an import of the package's own name from its folder reaches the
    /// folder again through an install, as in a workspace whose root depends on
    /// every package. A copy below `node_modules` found itself that way; the
    /// linked folder needs the same install, or the import leaves for the
    /// authored sources and every class there exists twice.
    pub(super) fn package_installs_itself(&self, root: &Path, name: &str) -> bool {
        root.ancestors()
            .take_while(|dir| dir.starts_with(&self.project_root))
            .map(|dir| dir.join("node_modules").join(name))
            .find(|install| install.exists())
            .is_some_and(|install| canonical_path(&install) == root)
    }

    /// Report how many packages the check linked and how many it still copied,
    /// so a profile shows when a workspace misses the cheaper layout.
    pub(super) fn profile_package_placement(&self) {
        let profiler = vize_carton::profiler::global_profiler();
        if !profiler.is_enabled() || self.package_shadow_artifacts.is_empty() {
            return;
        }
        let mut linked = vize_carton::FxHashSet::default();
        for topology in self.package_shadow_artifacts.values() {
            linked.extend(topology.linked_targets());
        }
        let copied = self
            .package_shadow_manifests
            .iter()
            .filter(|(manifest, original)| {
                manifest
                    .file_name()
                    .is_some_and(|name| name == "package.json")
                    && original.strip_prefix(&self.project_root).ok()
                        != manifest.strip_prefix(&self.virtual_root).ok()
            })
            .count();
        profiler.record_counter("package_layout.linked", linked.len() as u64);
        profiler.record_counter("package_layout.copied", copied as u64);
    }
}
