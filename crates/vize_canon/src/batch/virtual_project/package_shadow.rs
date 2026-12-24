//! Importer-scoped package topology inside Canon's virtual project.

mod json_modules;
mod shared_files;
mod workspace_dependencies;
pub(super) use shared_files::{SharedFile, SharedFiles, SharedFilesKey};
use workspace_dependencies::WorkspaceShadowPlan;

use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};
use vize_carton::{FxHashMap, FxHashSet};

use crate::batch::error::CorsaResult;
use crate::package_route::PackageRouteKey;

use super::VirtualProject;
use super::build::mirrored_virtual_path;
use super::canonical_paths::{CanonicalPathGuard, canonical_path};
use super::package_shadow_groups::ShadowRebuild;

/// Directory of the shadows that give a package's private `#` imports their
/// scope manifest.
pub(super) const PRIVATE_PACKAGE_SCOPES_DIR: &str = "__vize_package_scopes__";

#[derive(Clone, Copy, Debug, Default, Eq, Ord, PartialEq, PartialOrd)]
pub(super) enum WorkspaceAliasAuthority {
    #[default]
    DuplicateTraversalBridge,
    SelectedWorkspaceDependency,
    /// The package's own generated folder, reached as TypeScript reaches it.
    LinkedPackage,
}

#[derive(Clone, Default)]
pub(super) struct PackageShadowTopology {
    /// Files of the package copies this binding reaches, shared with every
    /// other binding that reaches the same copy.
    pub(super) shared: Vec<SharedFiles>,
    /// Two copies disagreed about a path: `files` holds all files, merged in
    /// visit order, and `shared` is empty.
    merged_in_order: bool,
    pub(super) files: FxHashMap<PathBuf, PathBuf>,
    pub(super) manifests: FxHashMap<PathBuf, PathBuf>,
    pub(super) aliases: FxHashMap<PathBuf, PathBuf>,
    alias_authorities: FxHashMap<PathBuf, WorkspaceAliasAuthority>,
    pub(super) install_roots: FxHashMap<PathBuf, PathBuf>,
    /// The route's own package when its importer lives inside it (a nested
    /// consumer such as a library's `docs/` app, or a self-reference): its
    /// members are that importer's own sources on disk and are not copied.
    pub(super) local_package_root: Option<PathBuf>,
    #[cfg(test)]
    pub(super) route_visits: usize,
    #[cfg(test)]
    pub(super) traversal_roots: usize,
}

impl PackageShadowTopology {
    fn insert_duplicate_alias(&mut self, alias: PathBuf, target: PathBuf) {
        if !self.aliases.contains_key(&alias) {
            self.aliases.insert(alias.clone(), target);
            self.alias_authorities
                .insert(alias, WorkspaceAliasAuthority::DuplicateTraversalBridge);
        }
    }

    fn insert_selected_workspace_alias(&mut self, alias: PathBuf, target: PathBuf) {
        self.aliases.insert(alias.clone(), target);
        self.alias_authorities
            .insert(alias, WorkspaceAliasAuthority::SelectedWorkspaceDependency);
    }

    pub(super) fn link_package(&mut self, install: PathBuf, package: &Path) {
        if install == package {
            return;
        }
        self.aliases.insert(install.clone(), package.to_path_buf());
        self.alias_authorities
            .insert(install, WorkspaceAliasAuthority::LinkedPackage);
    }

    pub(super) fn linked_targets(&self) -> impl Iterator<Item = &PathBuf> {
        self.aliases
            .iter()
            .filter(|(alias, _)| {
                self.alias_authority(alias) == WorkspaceAliasAuthority::LinkedPackage
            })
            .map(|(_, target)| target)
    }

    pub(super) fn alias_authority(&self, alias: &Path) -> WorkspaceAliasAuthority {
        self.alias_authorities
            .get(alias)
            .copied()
            .unwrap_or_default()
    }
}

#[derive(Default)]
pub(super) struct PackageShadowTraversal {
    ancestors: FxHashSet<PathBuf>,
    visited: FxHashMap<(PathBuf, PathBuf), PathBuf>,
}

enum PackageShadowEntry {
    Entered,
    Duplicate(PathBuf),
    Cycle,
}

impl PackageShadowTraversal {
    fn enter(&mut self, route: &crate::PackageRoute, shadow_root: &Path) -> PackageShadowEntry {
        if !self.ancestors.insert(route.manifest_path.clone()) {
            return PackageShadowEntry::Cycle;
        }
        let identity = (route.package_root.clone(), route.manifest_path.clone());
        if let Some(primary_root) = self.visited.get(&identity) {
            let primary_root = primary_root.clone();
            self.ancestors.remove(&route.manifest_path);
            return PackageShadowEntry::Duplicate(primary_root);
        }
        self.visited.insert(identity, shadow_root.to_path_buf());
        PackageShadowEntry::Entered
    }

    fn exit(&mut self, route: &crate::PackageRoute) {
        self.ancestors.remove(&route.manifest_path);
    }
}

impl VirtualProject {
    pub(super) fn rebuild_package_shadows(&mut self) -> CorsaResult<()> {
        let _canonical_paths = CanonicalPathGuard::enter();
        if !self.package_shadows_initialized {
            self.package_shadow_files.clear();
            self.package_shadow_manifests.clear();
            self.package_shadow_artifacts.clear();
            self.package_shadow_file_owners.clear();
            self.package_shadow_groups = Default::default();
            self.package_shadow_manifest_owners.clear();
            self.package_shadow_source_paths.clear();
            self.package_shadow_dirty_keys
                .extend(self.package_routes.keys().cloned());
            self.package_shadows_initialized = true;
        }

        self.refresh_package_shadow_scopes();
        let plan = self.workspace_shadow_plan();
        let mut dirty = std::mem::take(&mut self.package_shadow_dirty_keys)
            .into_iter()
            .collect::<Vec<_>>();
        dirty.sort();
        self.incremental_shadow_bindings_rebuilt += dirty.len();
        let mut rebuild = ShadowRebuild::default();
        for key in dirty {
            self.remove_package_shadow_owner(&key, &mut rebuild);
            if let Some(topology) = self.package_shadow_topology(&key, &plan) {
                self.install_package_shadow_owner(key, topology, &mut rebuild);
            }
        }
        self.settle_shared_shadow_files(rebuild);
        #[cfg(test)]
        {
            self.package_shadow_listings += plan.shared_files.listings.get();
        }
        Ok(())
    }

    fn package_shadow_topology(
        &self,
        key: &PackageRouteKey,
        plan: &WorkspaceShadowPlan,
    ) -> Option<PackageShadowTopology> {
        // A negative binding has no shadow, and its consulted inputs are the
        // bulk of what a copy would duplicate.
        let binding = self.package_routes.get(key)?;
        let route = binding.route.as_ref()?;
        let mut topology = PackageShadowTopology::default();
        // A private `#` scope still needs its package's members beside it.
        if !binding.specifier.starts_with('#') {
            let package_root = canonical_path(&route.package_root);
            if canonical_path(&binding.importer_path).starts_with(&package_root) {
                topology.local_package_root = Some(package_root);
            }
        }

        if let Some(scope_manifest) = binding.context.scope_manifest_path.as_ref()
            && scope_manifest.is_file()
            && let Ok(virtual_manifest) =
                mirrored_virtual_path(&self.project_root, &self.virtual_root, scope_manifest)
        {
            topology
                .manifests
                .insert(virtual_manifest, scope_manifest.clone());
        }

        // Declaration emit uses Canon's canonical materialized identities.
        // Give them the same native package boundary/probes as importer roots.
        if let Ok(canonical_root) =
            mirrored_virtual_path(&self.project_root, &self.virtual_root, &route.package_root)
        {
            let mut traversal = PackageShadowTraversal::default();
            #[cfg(test)]
            {
                topology.traversal_roots += 1;
            }
            self.collect_route_shadow_topology(
                route,
                &canonical_root,
                &mut traversal,
                &mut topology,
                plan,
            );
        }

        if let Some(importer_virtual_path) = self
            .find_by_original(&binding.importer_path)
            .map(|file| file.virtual_path.clone())
        {
            let shadow_roots = if binding.specifier.starts_with('#') {
                vec![private_package_shadow_root(
                    &self.virtual_root,
                    &route.manifest_path,
                )]
            } else if let Some(root) = plan.selected_install_shadow(self, binding) {
                if plan.link_target(self, route, &root).is_none() {
                    topology
                        .install_roots
                        .insert(root.clone(), route.manifest_path.clone());
                }
                vec![root]
            } else if let (Some(package_name), Some(importer_dir)) = (
                route.package_name.as_deref(),
                importer_virtual_path.parent(),
            ) {
                self.package_shadow_scope_dirs(package_name, importer_dir)
                    .into_iter()
                    .map(|scope| scope.join("node_modules").join(package_name))
                    .collect()
            } else {
                return Some(topology);
            };
            for shadow_root in shadow_roots {
                // The traversal above already pinned the package's own folder.
                if !binding.specifier.starts_with('#')
                    && let Some(linked) = plan.link_target(self, route, &shadow_root)
                {
                    topology.link_package(shadow_root, &linked);
                    continue;
                }
                let mut traversal = PackageShadowTraversal::default();
                #[cfg(test)]
                {
                    topology.traversal_roots += 1;
                }
                self.collect_route_shadow_topology(
                    route,
                    &shadow_root,
                    &mut traversal,
                    &mut topology,
                    plan,
                );
            }
        }
        Some(topology)
    }

    /// Recompute the shared scope map and dirty every binding whose package
    /// moved, so a scope that opens or closes as importers arrive or leave is
    /// reinstalled instead of leaving a stale copy in the program (#4153).
    fn refresh_package_shadow_scopes(&mut self) {
        let next = self.shared_package_shadow_scopes();
        let drifted = self.package_shadow_scope_drift(&next);
        self.package_shadow_scopes = next;
        if drifted.is_empty() {
            return;
        }
        let keys = self
            .package_routes
            .iter()
            .filter(|(_, binding)| {
                binding
                    .route
                    .as_ref()
                    .and_then(|route| route.package_name.as_deref())
                    .is_some_and(|name| drifted.contains(name))
            })
            .map(|(key, _)| key.clone())
            .collect::<Vec<_>>();
        self.mark_package_shadow_dependents(keys);
    }

    fn collect_route_shadow_topology(
        &self,
        route: &crate::PackageRoute,
        shadow_root: &Path,
        traversal: &mut PackageShadowTraversal,
        topology: &mut PackageShadowTopology,
        plan: &WorkspaceShadowPlan,
    ) {
        match traversal.enter(route, shadow_root) {
            PackageShadowEntry::Cycle => return,
            PackageShadowEntry::Duplicate(primary_root) => {
                if shadow_root != primary_root {
                    topology
                        .insert_duplicate_alias(shadow_root.to_path_buf(), primary_root.clone());
                }
                // A second specifier can select a different export target from
                // the same manifest. Merge those leaf probes into the primary
                // physical copy, but do not walk its dependency graph again.
                self.collect_package_files(route, &primary_root, topology, &plan.shared_files);
                self.collect_package_json_module_shadows(
                    &route.package_root,
                    &primary_root,
                    topology,
                    &plan.json_modules,
                );
                return;
            }
            PackageShadowEntry::Entered => {}
        }
        #[cfg(test)]
        {
            topology.route_visits += 1;
        }
        topology.manifests.insert(
            shadow_root.join("package.json"),
            route.manifest_path.clone(),
        );
        self.collect_package_files(route, shadow_root, topology, &plan.shared_files);
        plan.link_self_install(self, route, shadow_root, topology);
        let mut nested_routes = route.nested_routes.iter().collect::<Vec<_>>();
        let private_dependencies = self.private_dependencies_for(&route.manifest_path);
        nested_routes.extend(private_dependencies.iter());
        nested_routes.sort_by(|left, right| left.manifest_path.cmp(&right.manifest_path));
        nested_routes.dedup();
        for nested in &nested_routes {
            let Some(package_name) = nested.package_name.as_deref() else {
                continue;
            };
            let install = shadow_root.join("node_modules").join(package_name);
            // Two packages of one name cannot share a link.
            let linked = plan.link_target(self, nested, &install).filter(|_| {
                nested_routes.iter().all(|other| {
                    other.package_name.as_deref() != Some(package_name)
                        || other.manifest_path == nested.manifest_path
                })
            });
            let root = linked.as_ref().unwrap_or(&install);
            self.collect_route_shadow_topology(nested, root, traversal, topology, plan);
            if let Some(linked) = &linked {
                topology.link_package(install, linked);
            }
        }
        self.collect_workspace_dependency_shadows(route, shadow_root, traversal, topology, plan);
        self.collect_package_json_module_shadows(
            &route.package_root,
            shadow_root,
            topology,
            &plan.json_modules,
        );
        traversal.exit(route);
    }
}

fn private_package_shadow_root(virtual_root: &Path, manifest_path: &Path) -> PathBuf {
    let manifest_path = canonical_path(manifest_path);
    let mut digest = Sha256::new();
    digest.update(b"vize-private-package-shadow:v1\0");
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        digest.update(manifest_path.as_os_str().as_bytes());
    }
    #[cfg(not(unix))]
    digest.update(manifest_path.as_os_str().to_string_lossy().as_bytes());
    let mut key = vize_carton::String::with_capacity(64);
    for nibble in digest
        .finalize()
        .into_iter()
        .flat_map(|byte| [byte >> 4, byte & 0x0f])
    {
        if let Some(digit) = char::from_digit(u32::from(nibble), 16) {
            key.push(digit);
        }
    }
    virtual_root
        .join(PRIVATE_PACKAGE_SCOPES_DIR)
        .join(key.as_str())
}
