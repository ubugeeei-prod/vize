//! File lists that every importer of one package copy shares.
//!
//! A shadow lists the generated files of a package below one directory. That
//! list depends on the package, the directory and the selected manifest targets
//! and never on the importer, so one rebuild builds it once and every binding
//! refers to it. The memo lives for a single rebuild: package sources cannot
//! change in between, and the next rebuild reads them again.

use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};
#[expect(
    clippy::disallowed_types,
    reason = "bindings share one immutable file list"
)]
use std::sync::Arc;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, Ordering};

use vize_carton::{FxHashMap, FxHashSet, cstr};

use super::super::VirtualProject;
use super::super::canonical_paths::canonical_path;
use super::PackageShadowTopology;
use crate::PackageRouteSource;

/// What a list was built from. Two lists with one key and equal files are
/// interchangeable, also across rebuilds.
#[derive(Clone, Debug, Eq, Hash, PartialEq)]
pub(in super::super) enum SharedFilesKey {
    /// Every registered source of the package at `root`.
    Members { root: PathBuf, shadow_root: PathBuf },
    /// Native probes of manifest targets, without the paths `members` lists.
    Targets {
        package_root: PathBuf,
        shadow_root: PathBuf,
        targets: Vec<PackageRouteSource>,
        members: Option<u64>,
    },
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub(in super::super) struct SharedFile {
    pub(in super::super) canonical: PathBuf,
    /// An authored module replaces an earlier entry for its path; companions
    /// and probes only fill a free one.
    replaces: bool,
}

#[derive(Debug)]
pub(in super::super) struct SharedShadowFiles {
    pub(in super::super) id: u64,
    pub(in super::super) key: SharedFilesKey,
    pub(in super::super) files: FxHashMap<PathBuf, SharedFile>,
    by_canonical: OnceLock<FxHashMap<PathBuf, Vec<PathBuf>>>,
}

#[expect(
    clippy::disallowed_types,
    reason = "bindings share one immutable file list"
)]
pub(in super::super) type SharedFiles = Arc<SharedShadowFiles>;

impl SharedShadowFiles {
    #[expect(
        clippy::disallowed_types,
        reason = "bindings share one immutable file list"
    )]
    fn create(key: SharedFilesKey, files: FxHashMap<PathBuf, SharedFile>) -> SharedFiles {
        static NEXT_ID: AtomicU64 = AtomicU64::new(0);
        Arc::new(Self {
            id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
            key,
            files,
            by_canonical: OnceLock::new(),
        })
    }

    pub(super) fn destinations_of(&self, canonical: &Path) -> &[PathBuf] {
        self.by_canonical
            .get_or_init(|| {
                let mut index = FxHashMap::<PathBuf, Vec<PathBuf>>::default();
                for (path, file) in &self.files {
                    index
                        .entry(file.canonical.clone())
                        .or_default()
                        .push(path.clone());
                }
                index
            })
            .get(canonical)
            .map(Vec::as_slice)
            .unwrap_or_default()
    }

    fn apply_to(&self, files: &mut FxHashMap<PathBuf, PathBuf>) {
        for (path, file) in &self.files {
            if file.replaces || !files.contains_key(path) {
                files.insert(path.clone(), file.canonical.clone());
            }
        }
    }
}

/// The lists one rebuild has built so far.
#[derive(Default)]
pub(in super::super) struct SharedFilesMemo {
    known: RefCell<FxHashMap<SharedFilesKey, SharedFiles>>,
    by_path: RefCell<FxHashMap<PathBuf, Vec<SharedFiles>>>,
    /// Pairs that name different sources for one path. Practically always
    /// empty: it takes two package copies installed over each other.
    disagreeing: RefCell<FxHashSet<(u64, u64)>>,
    pub(in super::super) listings: Cell<usize>,
}

impl SharedFilesMemo {
    fn disagree(&self, left: u64, right: u64) -> bool {
        let pairs = self.disagreeing.borrow();
        !pairs.is_empty() && pairs.contains(&(left.min(right), left.max(right)))
    }

    fn remember(&self, list: &SharedFiles) {
        let mut by_path = self.by_path.borrow_mut();
        for (path, file) in &list.files {
            let lists = by_path.entry(path.clone()).or_default();
            for other in lists.iter() {
                if other.files.get(path).map(|known| &known.canonical) != Some(&file.canonical) {
                    self.disagreeing
                        .borrow_mut()
                        .insert((other.id.min(list.id), other.id.max(list.id)));
                }
            }
            lists.push(list.clone());
        }
        self.known
            .borrow_mut()
            .insert(list.key.clone(), list.clone());
    }
}

impl PackageShadowTopology {
    fn merge(&mut self, list: &SharedFiles, memo: &SharedFilesMemo) {
        if !self.merged_in_order {
            if self.shared.iter().any(|known| known.id == list.id) {
                return;
            }
            if !self
                .shared
                .iter()
                .any(|known| memo.disagree(known.id, list.id))
            {
                self.shared.push(list.clone());
                return;
            }
            // The visit order decides a disputed path, so this binding keeps
            // its own merged copy of the files.
            self.merged_in_order = true;
            for known in std::mem::take(&mut self.shared) {
                known.apply_to(&mut self.files);
            }
        }
        list.apply_to(&mut self.files);
    }

    pub(super) fn has_file(&self, path: &Path) -> bool {
        self.files.contains_key(path)
            || self.shared.iter().any(|list| list.files.contains_key(path))
    }

    /// Sorted shadow paths of `canonical` below `shadow_root`.
    pub(super) fn destinations_of(&self, canonical: &Path, shadow_root: &Path) -> Vec<PathBuf> {
        let mut destinations = self
            .files
            .iter()
            .filter(|(_, source)| source.as_path() == canonical)
            .map(|(path, _)| path)
            .chain(
                self.shared
                    .iter()
                    .flat_map(|list| list.destinations_of(canonical)),
            )
            .filter(|path| path.starts_with(shadow_root))
            .cloned()
            .collect::<Vec<_>>();
        destinations.sort();
        destinations.dedup();
        destinations
    }

    #[cfg(test)]
    pub(in super::super) fn all_files(&self) -> FxHashMap<PathBuf, PathBuf> {
        let mut files = self.files.clone();
        for list in &self.shared {
            list.apply_to(&mut files);
        }
        files
    }
}

impl VirtualProject {
    /// Add the package's registered sources and the probes of its selected
    /// manifest targets below `shadow_root`.
    pub(super) fn collect_package_files(
        &self,
        route: &crate::PackageRoute,
        shadow_root: &Path,
        topology: &mut PackageShadowTopology,
        memo: &SharedFilesMemo,
    ) {
        let root = canonical_path(&route.package_root);
        // An importer inside the package reaches its members as its own
        // sources, and the package's entry modules forward to their one
        // mirror copy. Copying every member into each importer scope only
        // multiplies the shadow (nuxt/ui's docs app: 683 files per scope).
        let members = (topology.local_package_root.as_deref() != Some(root.as_path())).then(|| {
            let key = SharedFilesKey::Members {
                root: root.clone(),
                shadow_root: shadow_root.to_path_buf(),
            };
            self.shared_files(key, memo, || self.package_member_files(&root, shadow_root))
        });
        if let Some(members) = &members {
            topology.merge(members, memo);
        }
        if route.source_targets.is_empty() {
            return;
        }
        let key = SharedFilesKey::Targets {
            package_root: route.package_root.clone(),
            shadow_root: shadow_root.to_path_buf(),
            targets: route.source_targets.clone(),
            members: members.as_ref().map(|members| members.id),
        };
        let targets = self.shared_files(key, memo, || {
            let mut files = self.manifest_target_files(route, &root, shadow_root);
            if let Some(members) = &members {
                files.retain(|path, _| !members.files.contains_key(path));
            }
            files
        });
        if !targets.files.is_empty() {
            topology.merge(&targets, memo);
        }
    }

    fn shared_files(
        &self,
        key: SharedFilesKey,
        memo: &SharedFilesMemo,
        list: impl FnOnce() -> FxHashMap<PathBuf, SharedFile>,
    ) -> SharedFiles {
        if let Some(known) = memo.known.borrow().get(&key) {
            return known.clone();
        }
        memo.listings.set(memo.listings.get() + 1);
        let mut files = list();
        files.retain(|path, file| !hides_javascript_module(path, &file.canonical));
        // An unchanged list keeps its owners from earlier rebuilds.
        let list = self
            .package_shadow_groups
            .live_list(&key, &files)
            .unwrap_or_else(|| SharedShadowFiles::create(key, files));
        memo.remember(&list);
        list
    }

    fn package_member_files(
        &self,
        root: &Path,
        shadow_root: &Path,
    ) -> FxHashMap<PathBuf, SharedFile> {
        let mut sources = self
            .package_source_index
            .get(root)
            .into_iter()
            .flat_map(|sources| sources.values())
            .collect::<Vec<_>>();
        sources.sort_by(|left, right| left.0.cmp(&right.0));

        let mut files = FxHashMap::default();
        for (relative, canonical) in sources {
            let destination = shadow_root.join(relative);
            if relative
                .extension()
                .is_none_or(|extension| extension != "vue")
            {
                files.insert(
                    destination,
                    SharedFile {
                        canonical: canonical.clone(),
                        replaces: true,
                    },
                );
                continue;
            }
            let Some(name) = destination.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let suffix = if canonical
                .extension()
                .is_some_and(|extension| extension == "tsx")
            {
                ".tsx"
            } else {
                ".ts"
            };
            let stem = relative
                .file_stem()
                .and_then(|stem| stem.to_str())
                .unwrap_or(name);
            for companion in [cstr!("{name}{suffix}"), cstr!("{stem}.d.vue.ts")] {
                add_free(&mut files, destination.with_file_name(companion), canonical);
            }
        }
        files
    }

    fn manifest_target_files(
        &self,
        route: &crate::PackageRoute,
        root: &Path,
        shadow_root: &Path,
    ) -> FxHashMap<PathBuf, SharedFile> {
        let mut files = FxHashMap::default();
        for source in &route.source_targets {
            let Some(canonical) = self
                .find_by_original(&source.source_path)
                .map(|file| &file.virtual_path)
            else {
                continue;
            };
            let Some(relative_probe) = source.native_probe_relative_path(&route.package_root)
            else {
                continue;
            };
            add_free(&mut files, shadow_root.join(relative_probe), canonical);
            if let Some(relative_target) =
                source.declaration_target_relative_path(&route.package_root)
            {
                add_free(&mut files, shadow_root.join(relative_target), canonical);
            }
            self.add_workspace_dependency_targets(route, source, root, shadow_root, &mut files);
        }
        files
    }

    fn add_workspace_dependency_targets(
        &self,
        route: &crate::PackageRoute,
        source: &PackageRouteSource,
        root: &Path,
        shadow_root: &Path,
        files: &mut FxHashMap<PathBuf, SharedFile>,
    ) {
        // A source whose probe path is the source itself cannot name a
        // workspace dependency output. Skip before pairing it with every file.
        if source.source_path == source.native_probe_path {
            return;
        }
        let Some(indexed_sources) = self.package_source_index.get(root) else {
            return;
        };
        let mut sources = indexed_sources
            .iter()
            .map(|(source_path, (_, virtual_path))| (source_path, virtual_path))
            .collect::<Vec<_>>();
        sources.sort_by(|left, right| left.0.cmp(right.0));

        for (dependency, canonical) in sources {
            if let Some(relative_probe) =
                source.workspace_dependency_probe_relative_path(&route.package_root, dependency)
            {
                add_free(files, shadow_root.join(relative_probe), canonical);
            }
        }
    }
}

/// Whether a copy would sit where TypeScript looks first for the JavaScript
/// module it copies: a specifier ending in `App.vue.js` reaches `App.vue.ts`
/// before `App.vue.js`, so a copy forwarding there would forward to itself.
fn hides_javascript_module(path: &Path, canonical: &Path) -> bool {
    canonical
        .extension()
        .is_some_and(|extension| extension == "js" || extension == "jsx")
        && path
            .extension()
            .is_some_and(|extension| extension == "ts" || extension == "tsx")
        && path.with_extension("") == canonical.with_extension("")
}

fn add_free(files: &mut FxHashMap<PathBuf, SharedFile>, path: PathBuf, canonical: &Path) {
    files.entry(path).or_insert_with(|| SharedFile {
        canonical: canonical.to_path_buf(),
        replaces: false,
    });
}
