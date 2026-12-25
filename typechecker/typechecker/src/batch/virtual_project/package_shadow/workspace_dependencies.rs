//! Preserve real in-package install scopes inside workspace shadow copies.

use std::cell::RefCell;
use std::path::{Path, PathBuf};

use vize_carton::{FxHashMap, FxHashSet, String};

use super::{PackageShadowTopology, PackageShadowTraversal, VirtualProject};

type PackageIdentity = (PathBuf, PathBuf);

/// A workspace dependency install a shadow copy keeps: its shadow directory,
/// the binding whose route it installs, and the shared target it aliases.
type WorkspaceDependency = (
    PathBuf,
    crate::package_route::PackageRouteKey,
    Option<PathBuf>,
);

pub(super) struct WorkspaceShadowPlan {
    incoming: FxHashMap<PathBuf, FxHashSet<PackageIdentity>>,
    divergent: FxHashSet<String>,
    pub(super) json_modules: super::json_modules::PackageJsonModules,
    pub(super) shared_files: super::shared_files::SharedFilesMemo,
    /// Dependency installs per `(package root, shadow root)`. They read only
    /// this plan and route state that installing shadow owners never changes,
    /// so one rebuild finds them once for every binding of the package.
    dependencies: RefCell<FxHashMap<(PathBuf, PathBuf), Vec<WorkspaceDependency>>>,
    /// Whether the package at a root is installed for itself.
    self_installs: RefCell<FxHashMap<PathBuf, bool>>,
}

fn identity(route: &crate::PackageRoute) -> PackageIdentity {
    (
        super::super::canonical_paths::canonical_path(&route.package_root),
        super::super::canonical_paths::canonical_path(&route.manifest_path),
    )
}

impl WorkspaceShadowPlan {
    pub(super) fn selected_install_shadow(
        &self,
        project: &VirtualProject,
        binding: &crate::PackageRouteBinding,
    ) -> Option<PathBuf> {
        let route = binding.route.as_ref()?;
        let name = route.package_name.as_deref()?;
        if binding.specifier.starts_with('#')
            || !route.workspace_source
            || !self.divergent.contains(name)
        {
            return None;
        }
        let owner = binding
            .importer_path
            .ancestors()
            .find(|path| project.package_route_roots.contains_key(*path))?;
        let relative = route.package_link_root.strip_prefix(owner).ok()?;
        if !relative.ends_with(Path::new("node_modules").join(name)) {
            return None;
        }
        // Rebase the actual selected installation, not each importing source
        // directory. Divergent packages keep their own physical identity.
        super::super::build::mirrored_virtual_path(
            &project.project_root,
            &project.virtual_root,
            owner,
        )
        .ok()
        .map(|root| root.join(relative))
    }

    fn target(
        &self,
        importer: &Path,
        name: &str,
        route: &crate::PackageRoute,
        alias: &Path,
    ) -> Option<PathBuf> {
        let expected = identity(route);
        for directory in importer.parent()?.ancestors() {
            let candidate = directory.join("node_modules").join(name);
            let Some(identities) = self.incoming.get(&candidate) else {
                continue;
            };
            // The nearest visible root is authoritative, including a conflict.
            // A farther same-name package must not hide a divergent install.
            if identities.len() != 1
                || !identities.contains(&expected)
                || candidate.starts_with(alias)
                || alias.starts_with(&candidate)
            {
                return None;
            }
            return Some(candidate);
        }
        None
    }
}

impl WorkspaceShadowPlan {
    /// The folder a link at `install` leads to, when every importer that looks
    /// there means this package.
    pub(super) fn link_target(
        &self,
        project: &VirtualProject,
        route: &crate::PackageRoute,
        install: &Path,
    ) -> Option<PathBuf> {
        let linked = project.linked_package_root(route)?;
        let expected = identity(route);
        self.incoming
            .get(install)
            .is_none_or(|found| found.iter().all(|other| *other == expected))
            .then_some(linked)
    }

    /// Install a linked package for itself where the authored folder is.
    pub(super) fn link_self_install(
        &self,
        project: &VirtualProject,
        route: &crate::PackageRoute,
        shadow_root: &Path,
        topology: &mut PackageShadowTopology,
    ) {
        let Some(name) = route.package_name.as_deref() else {
            return;
        };
        let install = shadow_root.join("node_modules").join(name);
        if self.link_target(project, route, &install).as_deref() != Some(shadow_root) {
            return;
        }
        let root = super::super::canonical_paths::canonical_path(&route.package_root);
        let known = self.self_installs.borrow().get(&root).copied();
        let installed = known.unwrap_or_else(|| {
            let installed = project.package_installs_itself(&root, name);
            self.self_installs.borrow_mut().insert(root, installed);
            installed
        });
        if installed {
            topology.link_package(install, shadow_root);
        }
    }
}

impl VirtualProject {
    pub(super) fn workspace_shadow_plan(&self) -> WorkspaceShadowPlan {
        let mut identities = FxHashMap::<String, FxHashSet<_>>::default();
        for binding in self.package_routes.values() {
            if !binding.specifier.starts_with('#')
                && let Some(route) = binding.route.as_ref()
                && let Some(name) = route.package_name.as_ref()
            {
                identities
                    .entry(name.clone())
                    .or_default()
                    .insert(identity(route));
            }
        }
        let mut plan = WorkspaceShadowPlan {
            incoming: FxHashMap::default(),
            divergent: identities
                .into_iter()
                .filter_map(|(name, roots)| (roots.len() > 1).then_some(name))
                .collect(),
            json_modules: Default::default(),
            shared_files: Default::default(),
            dependencies: Default::default(),
            self_installs: Default::default(),
        };
        for binding in self.package_routes.values() {
            if binding.specifier.starts_with('#') {
                continue;
            }
            let Some(route) = binding.route.as_ref() else {
                continue;
            };
            let Some(name) = route.package_name.as_deref() else {
                continue;
            };
            let Some(directory) = self
                .find_by_original(&binding.importer_path)
                .and_then(|file| file.virtual_path.parent())
            else {
                continue;
            };
            let roots = plan.selected_install_shadow(self, binding).map_or_else(
                || {
                    self.package_shadow_scope_dirs(name, directory)
                        .into_iter()
                        .map(|scope| scope.join("node_modules").join(name))
                        .collect()
                },
                |root| vec![root],
            );
            for root in roots {
                plan.incoming
                    .entry(root)
                    .or_default()
                    .insert(identity(route));
            }
        }
        plan
    }

    pub(super) fn private_dependencies_for(&self, manifest: &Path) -> Vec<crate::PackageRoute> {
        let mut routes = self
            .package_route_manifests
            .get(manifest)
            .into_iter()
            .flatten()
            .filter_map(|key| self.package_routes.get(key))
            .filter(|binding| binding.specifier.starts_with('#'))
            .filter_map(|binding| binding.route.as_ref())
            .flat_map(|route| route.nested_routes.iter().cloned())
            .collect::<Vec<_>>();
        routes.sort_by(|left, right| left.manifest_path.cmp(&right.manifest_path));
        routes.dedup();
        routes
    }

    /// The installs below `shadow_root` that sources of the workspace package at
    /// `root` import, sorted and deduplicated as the topology consumes them.
    fn workspace_dependencies(
        &self,
        root: &Path,
        shadow_root: &Path,
        plan: &WorkspaceShadowPlan,
    ) -> Vec<WorkspaceDependency> {
        let Some(sources) = self.package_source_index.get(root) else {
            return Vec::new();
        };
        let mut dependencies = Vec::new();
        for (source, (source_relative, _)) in sources {
            let Some(keys) = self.package_route_importers.get(source) else {
                continue;
            };
            for key in keys {
                let Some(binding) = self.package_routes.get(key) else {
                    continue;
                };
                // Private imports already retain their manifest-keyed topology.
                if binding.specifier.starts_with('#') {
                    continue;
                }
                let Some(dependency) = binding.route.as_ref() else {
                    continue;
                };
                let Some(name) = dependency.package_name.as_deref() else {
                    continue;
                };
                let Ok(relative) = dependency.package_link_root.strip_prefix(root) else {
                    // A root/shared install already uses the common shadow
                    // scope. Inventing deeper copies splits class identity.
                    continue;
                };
                if !relative.ends_with(Path::new("node_modules").join(name)) {
                    continue;
                }
                let shadow = shadow_root.join(relative);
                let target = dependency
                    .workspace_source
                    .then(|| {
                        plan.target(
                            &shadow_root.join(source_relative),
                            name,
                            dependency,
                            &shadow,
                        )
                    })
                    .flatten();
                dependencies.push((shadow, dependency, target, key));
            }
        }
        dependencies.sort_by(|(left, left_route, _, _), (right, right_route, _, _)| {
            (left, &left_route.manifest_path).cmp(&(right, &right_route.manifest_path))
        });
        dependencies.dedup_by(
            |(left, left_route, left_target, _), (right, right_route, right_target, _)| {
                left == right && left_route == right_route && left_target == right_target
            },
        );
        dependencies
            .into_iter()
            .map(|(shadow, _, target, key)| (shadow, key.clone(), target))
            .collect()
    }

    pub(super) fn collect_workspace_dependency_shadows(
        &self,
        route: &crate::PackageRoute,
        shadow_root: &Path,
        traversal: &mut PackageShadowTraversal,
        topology: &mut PackageShadowTopology,
        plan: &WorkspaceShadowPlan,
    ) {
        if !route.workspace_source {
            return;
        }
        let root = super::super::canonical_paths::canonical_path(&route.package_root);
        let memo_key = (root, shadow_root.to_path_buf());
        let known = plan.dependencies.borrow().get(&memo_key).cloned();
        let entries = match known {
            Some(entries) => entries,
            None => {
                let entries = self.workspace_dependencies(&memo_key.0, shadow_root, plan);
                plan.dependencies
                    .borrow_mut()
                    .insert(memo_key, entries.clone());
                entries
            }
        };
        let dependencies = entries
            .into_iter()
            .filter_map(|(shadow, key, target)| {
                let dependency = self.package_routes.get(&key)?.route.as_ref()?;
                Some((shadow, dependency, target))
            })
            .collect::<Vec<_>>();
        let mut remaining = dependencies.as_slice();
        while let Some((shadow, dependency, target)) = remaining.first() {
            let count = remaining.partition_point(|entry| entry.0 == *shadow);
            let Some((group, tail)) = remaining.split_at_checked(count) else {
                break;
            };
            if let Some(linked) = plan.link_target(self, dependency, shadow)
                && group
                    .iter()
                    .all(|(_, route, _)| identity(route) == identity(dependency))
            {
                self.collect_route_shadow_topology(dependency, &linked, traversal, topology, plan);
                topology.link_package(shadow.clone(), &linked);
                remaining = tail;
                continue;
            }
            let shared_target = target.as_ref().filter(|target| {
                group.iter().all(|(_, route, candidate)| {
                    identity(route) == identity(dependency) && candidate.as_ref() == Some(*target)
                })
            });
            if let Some(target) = shared_target {
                topology.insert_selected_workspace_alias(shadow.clone(), target.clone());
                // Pin the target's authored files and raw manifest under this
                // owner too; another binding's refresh/removal cannot dangle it.
                self.collect_route_shadow_topology(dependency, target, traversal, topology, plan);
            } else {
                // An uncertain or divergent incoming scope retains the bound
                // installation's own topology rather than aliasing by name.
                for (_, route, _) in group {
                    self.collect_route_shadow_topology(route, shadow, traversal, topology, plan);
                }
                if dependency.workspace_source
                    && topology.manifests.get(&shadow.join("package.json"))
                        == Some(&dependency.manifest_path)
                    && group
                        .iter()
                        .all(|(_, route, _)| identity(route) == identity(dependency))
                {
                    topology
                        .install_roots
                        .insert(shadow.clone(), dependency.manifest_path.clone());
                }
            }
            remaining = tail;
        }
    }
}
