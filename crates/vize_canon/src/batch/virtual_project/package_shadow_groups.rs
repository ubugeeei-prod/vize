//! Ownership of the file lists that package shadows share.
//!
//! Bindings own a whole list instead of each of its files. The first binding
//! key still decides which source a path carries, exactly as it does for the
//! files a binding owns alone.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use vize_carton::{FxHashMap, FxHashSet};

use super::VirtualProject;
use super::package_shadow::{SharedFile, SharedFiles, SharedFilesKey};
use crate::package_route::PackageRouteKey;

struct Group {
    list: SharedFiles,
    owners: BTreeSet<PackageRouteKey>,
}

#[derive(Default)]
pub(super) struct PackageShadowGroups {
    groups: FxHashMap<u64, Group>,
    by_key: FxHashMap<SharedFilesKey, Vec<u64>>,
    by_path: FxHashMap<PathBuf, Vec<u64>>,
}

/// What one rebuild still has to settle for its lists.
#[derive(Default)]
pub(super) struct ShadowRebuild {
    announced: FxHashSet<u64>,
    retired: FxHashSet<u64>,
    /// Lists whose deciding owner changed.
    unsettled: FxHashMap<u64, SharedFiles>,
}

impl PackageShadowGroups {
    pub(super) fn live_list(
        &self,
        key: &SharedFilesKey,
        files: &FxHashMap<PathBuf, SharedFile>,
    ) -> Option<SharedFiles> {
        self.by_key
            .get(key)?
            .iter()
            .filter_map(|id| self.groups.get(id))
            .map(|group| &group.list)
            .find(|list| list.files == *files)
            .cloned()
    }

    /// The first owner of `path` among the shared lists, and its source.
    pub(super) fn winner(&self, path: &Path) -> Option<(&PackageRouteKey, &PathBuf)> {
        self.by_path
            .get(path)?
            .iter()
            .filter_map(|id| {
                let group = self.groups.get(id)?;
                Some((
                    group.owners.first()?,
                    &group.list.files.get(path)?.canonical,
                ))
            })
            .min_by_key(|(owner, _)| *owner)
    }

    /// Whether the deciding owner of the list changed.
    fn add_owner(&mut self, list: &SharedFiles, key: &PackageRouteKey) -> bool {
        let group = self.groups.entry(list.id).or_insert_with(|| {
            self.by_key
                .entry(list.key.clone())
                .or_default()
                .push(list.id);
            for path in list.files.keys() {
                self.by_path.entry(path.clone()).or_default().push(list.id);
            }
            Group {
                list: list.clone(),
                owners: BTreeSet::new(),
            }
        });
        let decides = group.owners.first().is_none_or(|winner| key < winner);
        group.owners.insert(key.clone());
        decides
    }

    fn remove_owner(&mut self, list: &SharedFiles, key: &PackageRouteKey) -> bool {
        let Some(group) = self.groups.get_mut(&list.id) else {
            return false;
        };
        let decided = group.owners.first() == Some(key);
        group.owners.remove(key);
        if group.owners.is_empty() {
            self.groups.remove(&list.id);
            release(&mut self.by_key, &list.key, list.id);
            for path in list.files.keys() {
                release(&mut self.by_path, path, list.id);
            }
        }
        decided
    }

    #[cfg(test)]
    pub(super) fn owners_by_path(
        &self,
    ) -> impl Iterator<Item = (&PathBuf, &PackageRouteKey, &PathBuf)> {
        self.groups.values().flat_map(|group| {
            group.list.files.iter().flat_map(|(path, file)| {
                group
                    .owners
                    .iter()
                    .map(move |owner| (path, owner, &file.canonical))
            })
        })
    }
}

fn release<K: Eq + std::hash::Hash>(index: &mut FxHashMap<K, Vec<u64>>, key: &K, id: u64) {
    let empty = index.get_mut(key).is_some_and(|ids| {
        ids.retain(|known| *known != id);
        ids.is_empty()
    });
    if empty {
        index.remove(key);
    }
}

impl VirtualProject {
    pub(super) fn own_shared_shadow_files(
        &mut self,
        key: &PackageRouteKey,
        lists: &[SharedFiles],
        rebuild: &mut ShadowRebuild,
    ) {
        for list in lists {
            if rebuild.announced.insert(list.id) {
                self.incremental_materialized_candidates
                    .extend(list.files.keys().cloned());
            }
            if self.package_shadow_groups.add_owner(list, key) {
                rebuild.unsettled.insert(list.id, list.clone());
            }
        }
    }

    pub(super) fn disown_shared_shadow_files(
        &mut self,
        key: &PackageRouteKey,
        lists: &[SharedFiles],
        rebuild: &mut ShadowRebuild,
    ) {
        for list in lists {
            if rebuild.retired.insert(list.id) {
                self.retired_package_shadow_paths
                    .extend(list.files.keys().cloned());
                self.incremental_materialized_candidates
                    .extend(list.files.keys().cloned());
            }
            if self.package_shadow_groups.remove_owner(list, key) {
                rebuild.unsettled.insert(list.id, list.clone());
            }
        }
    }

    /// Publish the deciding source of every path whose owners changed. Doing
    /// this once per list, after all bindings moved, keeps a changed package
    /// from being walked again for each of its importers.
    pub(super) fn settle_shared_shadow_files(&mut self, rebuild: ShadowRebuild) {
        for list in rebuild.unsettled.into_values() {
            for path in list.files.keys() {
                let was_present = self.package_shadow_files.contains_key(path);
                self.refresh_shadow_file(path);
                match (was_present, self.package_shadow_files.contains_key(path)) {
                    (false, true) => self.track_materialized_link_path(path),
                    (true, false) => self.untrack_materialized_link_path(path),
                    _ => {}
                }
            }
        }
    }

    /// Every owner of every shadow file, shared or not.
    #[cfg(test)]
    pub(super) fn all_shadow_file_owners(&self) -> FxHashMap<PathBuf, super::PackageShadowOwners> {
        let mut owners = self.package_shadow_file_owners.clone();
        for (path, owner, source) in self.package_shadow_groups.owners_by_path() {
            owners
                .entry(path.clone())
                .or_default()
                .insert(owner.clone(), source.clone());
        }
        owners
    }
}
