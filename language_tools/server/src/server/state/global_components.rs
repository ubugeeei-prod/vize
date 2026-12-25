//! Discovery and caching of workspace declarations used by Vue globals.

mod editor_options;

use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use futures::{channel::oneshot, lock::Mutex as AsyncMutex};
use ignore::{DirEntry, WalkBuilder};
use parking_lot::RwLock;
use tower_lsp::lsp_types::Url;

#[cfg(test)]
use parking_lot::Mutex;
#[cfg(test)]
use std::sync::atomic::AtomicUsize;

use super::ServerState;

struct CachedPaths {
    generation: u64,
    paths: Vec<PathBuf>,
}

pub(super) struct GlobalComponentReferences {
    pub(super) tag_names: super::global_tag_names::GlobalTagNamesCache,
    paths: RwLock<Option<CachedPaths>>,
    scan_lock: AsyncMutex<()>,
    generation: AtomicU64,
    watcher_supported: AtomicBool,
    #[cfg(test)]
    scan_count: AtomicUsize,
    #[cfg(test)]
    last_scan_thread: Mutex<Option<std::thread::ThreadId>>,
}

impl GlobalComponentReferences {
    pub(super) fn new() -> Self {
        Self {
            tag_names: Default::default(),
            paths: RwLock::new(None),
            scan_lock: AsyncMutex::new(()),
            generation: AtomicU64::new(0),
            watcher_supported: AtomicBool::new(false),
            #[cfg(test)]
            scan_count: AtomicUsize::new(0),
            #[cfg(test)]
            last_scan_thread: Mutex::new(None),
        }
    }

    pub(super) fn invalidate(&self) {
        self.generation.fetch_add(1, Ordering::AcqRel);
        *self.paths.write() = None;
        self.tag_names.clear();
    }

    fn cached_paths(&self) -> Option<Vec<PathBuf>> {
        let generation = self.generation.load(Ordering::Acquire);
        self.paths
            .read()
            .as_ref()
            .filter(|cached| cached.generation == generation)
            .map(|cached| cached.paths.clone())
    }

    async fn paths<F>(&self, mut workspace_root: F) -> Vec<PathBuf>
    where
        F: FnMut() -> Option<PathBuf>,
    {
        loop {
            if let Some(paths) = self.cached_paths() {
                return paths;
            }

            let _scan = self.scan_lock.lock().await;
            if let Some(paths) = self.cached_paths() {
                return paths;
            }
            let generation = self.generation.load(Ordering::Acquire);
            let paths = match workspace_root() {
                Some(root) => {
                    #[cfg(test)]
                    self.scan_count.fetch_add(1, Ordering::AcqRel);
                    let discovery = discover_in_background(root).await;
                    #[cfg(test)]
                    if let Some(thread_id) = discovery.thread_id {
                        *self.last_scan_thread.lock() = Some(thread_id);
                    }
                    discovery.paths
                }
                None => Vec::new(),
            };

            let mut cached = self.paths.write();
            if self.generation.load(Ordering::Acquire) != generation {
                drop(cached);
                continue;
            }
            *cached = Some(CachedPaths {
                generation,
                paths: paths.clone(),
            });
            return paths;
        }
    }
}

impl ServerState {
    pub(crate) async fn global_component_reference_paths(&self) -> Vec<PathBuf> {
        self.global_component_references
            .paths(|| self.get_workspace_root())
            .await
    }

    pub(crate) fn invalidate_global_component_references<I, U>(&self, uris: I) -> bool
    where
        I: IntoIterator<Item = U>,
        U: AsRef<str>,
    {
        let Some(root) = self.get_workspace_root() else {
            return false;
        };
        if !uris
            .into_iter()
            .any(|uri| is_discoverable_declaration_uri(&root, uri.as_ref()))
        {
            return false;
        }
        self.global_component_references.invalidate();
        self.batch_cache.invalidate();
        true
    }

    pub(crate) fn set_global_component_watcher_supported(&self, supported: bool) {
        self.global_component_references
            .watcher_supported
            .store(supported, Ordering::Release);
    }

    pub(crate) fn global_component_watcher_supported(&self) -> bool {
        self.global_component_references
            .watcher_supported
            .load(Ordering::Acquire)
    }
}

struct DiscoveryResult {
    paths: Vec<PathBuf>,
    #[cfg(test)]
    thread_id: Option<std::thread::ThreadId>,
}

async fn discover_in_background(root: PathBuf) -> DiscoveryResult {
    let (sender, receiver) = oneshot::channel();
    let spawned = std::thread::Builder::new()
        .name("vize-global-components".to_string())
        .spawn(move || {
            let paths = collect_workspace_declarations(&root);
            let _ = sender.send(DiscoveryResult {
                paths,
                #[cfg(test)]
                thread_id: Some(std::thread::current().id()),
            });
        });
    if let Err(error) = spawned {
        tracing::warn!("failed to spawn global component discovery: {error}");
        return DiscoveryResult {
            paths: Vec::new(),
            #[cfg(test)]
            thread_id: None,
        };
    }
    receiver.await.unwrap_or_else(|_| DiscoveryResult {
        paths: Vec::new(),
        #[cfg(test)]
        thread_id: None,
    })
}

fn collect_workspace_declarations(root: &Path) -> Vec<PathBuf> {
    vize_shared_lib::micro_count!("lsp.global_components.canonicalize.calls", 1);
    let (root, regular_paths_are_physical) = match root.canonicalize() {
        Ok(root) => (root, true),
        Err(_) => (root.to_path_buf(), false),
    };
    let mut builder = WalkBuilder::new(&root);
    builder
        .hidden(false)
        .ignore(false)
        .git_global(false)
        .git_ignore(false)
        .git_exclude(false)
        .parents(false)
        .follow_links(false)
        .filter_entry(should_visit);

    let mut paths = Vec::new();
    for entry in builder.build().flatten() {
        let path = entry.path();
        if !is_declaration_file(path) {
            continue;
        }
        let Ok(metadata) = entry.metadata() else {
            continue;
        };
        if metadata.is_file() && metadata.len() <= 4 * 1024 * 1024 {
            let path = if regular_paths_are_physical
                && entry.file_type().is_some_and(|kind| kind.is_file())
            {
                path.to_path_buf()
            } else {
                vize_shared_lib::micro_count!("lsp.global_components.canonicalize.calls", 1);
                std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
            };
            paths.push(path);
        }
    }
    paths.sort();
    paths.dedup();
    paths
}

fn should_visit(entry: &DirEntry) -> bool {
    if vize_carton::path::is_git_metadata_path(entry.path()) {
        return false;
    }
    if entry.depth() == 0 || !entry.file_type().is_some_and(|kind| kind.is_dir()) {
        return true;
    }
    !is_excluded_directory(entry.file_name())
}

fn is_discoverable_declaration_uri(root: &Path, uri: &str) -> bool {
    let uri_path = Url::parse(uri)
        .ok()
        .and_then(|url| url.to_file_path().ok())
        .unwrap_or_else(|| PathBuf::from(uri));
    let Ok(relative) = uri_path.strip_prefix(root) else {
        return false;
    };
    is_declaration_file(relative)
        && relative.components().all(|component| {
            !matches!(component, Component::Normal(name) if is_excluded_directory(name))
        })
}

pub(super) fn is_excluded_directory(name: &OsStr) -> bool {
    matches!(
        name.to_str(),
        Some(".git" | "node_modules" | "target" | "coverage" | "dist")
    )
}

fn is_declaration_file(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            name.ends_with(".d.ts") || name.ends_with(".d.mts") || name.ends_with(".d.cts")
        })
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::Ordering;
    use std::sync::{Arc, Barrier};

    use super::{ServerState, collect_workspace_declarations};

    const DECLARATION: &str =
        "declare module 'vue' { interface GlobalComponents { NuxtCard: unknown } }";

    #[test]
    fn finds_hidden_workspace_declarations_without_scanning_dependencies() {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join(".nuxt")).unwrap();
        std::fs::create_dir_all(root.path().join("node_modules/pkg")).unwrap();
        std::fs::write(root.path().join("components.d.ts"), DECLARATION).unwrap();
        std::fs::write(
            root.path().join(".nuxt/imports.d.ts"),
            "declare global { const useRoute: () => unknown }\nexport {}\n",
        )
        .unwrap();
        std::fs::write(
            root.path().join("node_modules/pkg/global.d.ts"),
            DECLARATION,
        )
        .unwrap();
        std::fs::write(root.path().join("unrelated.d.ts"), "interface Plain {}\n").unwrap();
        std::fs::File::create(root.path().join("oversized.d.ts"))
            .unwrap()
            .set_len(4 * 1024 * 1024 + 1)
            .unwrap();

        let paths = collect_workspace_declarations(root.path());
        assert_eq!(paths.len(), 3, "{paths:?}");
        assert!(paths.iter().any(|path| path.ends_with("components.d.ts")));
        assert!(
            paths
                .iter()
                .any(|path| path.ends_with(".nuxt/imports.d.ts"))
        );
        assert!(paths.iter().any(|path| path.ends_with("unrelated.d.ts")));
        assert!(paths.iter().all(|path| !path.ends_with("oversized.d.ts")));
        assert!(
            paths
                .iter()
                .all(|path| !path.starts_with(root.path().join("node_modules")))
        );
    }

    #[cfg(unix)]
    #[test]
    fn resolves_workspace_and_declaration_symlinks_to_one_physical_path() {
        let container = tempfile::tempdir().unwrap();
        let workspace = container.path().join("workspace");
        let alias = container.path().join("workspace-alias");
        std::fs::create_dir(&workspace).unwrap();
        let declaration = workspace.join("components.d.ts");
        let declaration_alias = workspace.join("components-alias.d.ts");
        std::fs::write(&declaration, DECLARATION).unwrap();
        std::os::unix::fs::symlink(&declaration, &declaration_alias).unwrap();
        std::os::unix::fs::symlink(&workspace, &alias).unwrap();

        assert_eq!(
            collect_workspace_declarations(&alias),
            vec![declaration.canonicalize().unwrap()]
        );
    }

    #[test]
    fn concurrent_cold_lookups_share_one_background_scan() {
        let root = tempfile::tempdir().unwrap();
        std::fs::write(root.path().join("components.d.ts"), DECLARATION).unwrap();
        let state = Arc::new(ServerState::new());
        state.set_workspace_root(root.path().to_path_buf());
        let barrier = Arc::new(Barrier::new(3));
        let callers = (0..2)
            .map(|_| {
                let state = state.clone();
                let barrier = barrier.clone();
                std::thread::spawn(move || {
                    barrier.wait();
                    let caller_thread = std::thread::current().id();
                    let paths = crate::runtime::block_on(state.global_component_reference_paths());
                    (caller_thread, paths)
                })
            })
            .collect::<Vec<_>>();
        barrier.wait();

        let caller_results = callers
            .into_iter()
            .map(|caller| caller.join().unwrap())
            .collect::<Vec<_>>();
        let scan_thread = state
            .global_component_references
            .last_scan_thread
            .lock()
            .as_ref()
            .copied()
            .expect("background scan thread should be recorded");
        for (caller_thread, paths) in caller_results {
            assert_eq!(paths.len(), 1);
            assert_ne!(scan_thread, caller_thread);
        }
        assert_eq!(
            state
                .global_component_references
                .scan_count
                .load(Ordering::Acquire),
            1
        );
    }

    #[test]
    fn invalidation_during_cold_lookup_discards_the_old_generation() {
        let old = tempfile::tempdir().unwrap();
        let new = tempfile::tempdir().unwrap();
        std::fs::write(old.path().join("old.d.ts"), DECLARATION).unwrap();
        std::fs::write(new.path().join("new.d.ts"), DECLARATION).unwrap();
        let references = super::GlobalComponentReferences::new();
        let mut lookups = 0;
        let paths = crate::runtime::block_on(references.paths(|| {
            lookups += 1;
            if lookups == 1 {
                references.invalidate();
                Some(old.path().to_path_buf())
            } else {
                Some(new.path().to_path_buf())
            }
        }));

        assert_eq!(lookups, 2, "the invalidated lookup must run again");
        assert_eq!(paths, [new.path().join("new.d.ts").canonicalize().unwrap()]);
        assert_eq!(references.cached_paths(), Some(paths));
        assert_eq!(references.scan_count.load(Ordering::Acquire), 2);
    }
}

#[cfg(test)]
mod event_tests;
