//! Imported type modules shared by the components of one stability window.
//!
//! Every component of a batch that imports a shared type walks the same
//! modules. A graph keeps what those walks have in common: each module is read
//! and digested once, each import edge is resolved once, and the walk from one
//! module for one set of requested exports is computed once. A component then
//! resolves only its own imports and merges the modules of the finished walks.
//!
//! A graph serves one batch generation and one resolution context: the
//! selected project and the revision of its options. Nothing in it depends on
//! the importing component. A compile outside a batch walks a graph of its
//! own, so it observes the files as they are at that moment.
//!
//! A graph keeps what it observed, not what went wrong: a module that could
//! not be read is read again by the next walk that reaches it, and a walk
//! that met such a module is not kept.
//!
//! Workers that need the same retained walk share its computation as well as
//! its result. The walk never asks for another closure, so even cyclic imports
//! cannot make its worker wait for a closure held by another worker.

#![expect(
    clippy::disallowed_types,
    reason = "one graph is shared by the parallel workers of a batch"
)]

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex, OnceLock, PoisonError};

use vize_carton::{FxHashMap, String};

use super::super::batch_epoch::NO_EPOCH;
use super::attempt::Attempted;
use super::closure::TypeClosure;
use super::resolution::{path_key, project::Project, resolve_import_path_with_project};
use super::walk::{RequestedExports, TypeDependency};
use super::work::{self, Step, count};
use super::{FileTypeSummary, summary_cache};

/// A module's position in its graph.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(super) struct ModuleId(u32);

type ClosureCell = Arc<ClosureSlot>;
type EntryCell = Arc<OnceLock<Option<ModuleId>>>;

#[derive(Default)]
struct ClosureSlot {
    walk: Attempted<Arc<TypeClosure>>,
    /// An incomplete first attempt cannot satisfy waiting callers. Retry the
    /// traversal independently until one complete attempt can be retained.
    parallel_retry: AtomicBool,
    /// Once a walk exceeds the memory budget, callers traverse independently:
    /// no result can be retained to satisfy callers waiting behind it.
    unretained: AtomicBool,
}

/// Module ids the kept walks of one graph may hold: 32 MB. Each walk holds
/// two ids per module it reached, so many different requests into a wide
/// barrel add up. Past this the graph still serves every read and every
/// resolution from memory; only the walks over them are repeated.
const KEPT_WALK_IDS: usize = (32 << 20) / size_of::<ModuleId>();

pub(super) struct Module {
    path: PathBuf,
    /// The name of this module in dependency lists.
    pub(super) key: String,
    facts: Attempted<ModuleFacts>,
    /// Finished walks from this module, by requested exports.
    closures: Mutex<FxHashMap<RequestedExports, ClosureCell>>,
}

impl Module {
    /// Read this module once: later walks of its graph reuse the summary.
    pub(super) fn facts(&self) -> Option<&ModuleFacts> {
        let read = || {
            let summary = summary_cache::load(&self.path).ok_or(())?;
            let edges = summary
                .dependencies
                .iter()
                .map(|_| Edge::default())
                .collect();
            Ok::<_, ()>(ModuleFacts { summary, edges })
        };
        self.facts.get_or_attempt(read).ok()
    }
}

/// What one read of a module's file established.
pub(super) struct ModuleFacts {
    pub(super) summary: Arc<FileTypeSummary>,
    /// One edge per dependency of `summary`, in the same order.
    pub(super) edges: Box<[Edge]>,
}

/// An import or re-export of a module and the module it resolves to, found
/// on first use.
#[derive(Default)]
pub(super) struct Edge {
    /// Set by the worker that reads this edge's target ahead of its walk.
    taken: AtomicBool,
    target: OnceLock<Option<ModuleId>>,
}

/// Unread targets each read-ahead thread is given at least, and the most
/// threads one module's read-ahead uses. A probe is one metadata call: a few
/// microseconds on Unix, tens on Windows, where a thread costs about as much
/// to start as a few probes.
const READ_AHEAD_PER_THREAD: usize = 32;
const READ_AHEAD_THREADS: usize = 8;

/// The read-ahead threads this process may use, asked of the system once.
fn read_ahead_threads() -> usize {
    static THREADS: OnceLock<usize> = OnceLock::new();
    *THREADS.get_or_init(|| {
        std::thread::available_parallelism()
            .map_or(1, |threads| threads.get().min(READ_AHEAD_THREADS))
    })
}

/// Slots of the first chunk; each later chunk doubles the one before it.
const FIRST_CHUNK: usize = 16;
const CHUNKS: usize = 32;

/// Modules by id. A slot never moves once filled, so a walk reads modules
/// without a lock while other workers add more.
#[derive(Default)]
struct ModuleTable {
    chunks: [OnceLock<Box<[OnceLock<Module>]>>; CHUNKS],
}

impl ModuleTable {
    fn slot(&self, id: ModuleId, fill: bool) -> Option<&OnceLock<Module>> {
        // Chunk `c` holds `FIRST_CHUNK << c` slots and starts after the
        // `FIRST_CHUNK * (2^c - 1)` slots of the chunks before it.
        let index = usize::try_from(id.0).ok()?;
        let chunk = (index / FIRST_CHUNK + 1).checked_ilog2()?;
        let start = FIRST_CHUNK * ((1_usize << chunk) - 1);
        let cell = self.chunks.get(usize::try_from(chunk).ok()?)?;
        let slots = if fill {
            cell.get_or_init(|| (0..FIRST_CHUNK << chunk).map(|_| OnceLock::new()).collect())
        } else {
            cell.get()?
        };
        slots.get(index - start)
    }

    fn get(&self, id: ModuleId) -> Option<&Module> {
        self.slot(id, false)?.get()
    }

    fn insert(&self, id: ModuleId, module: Module) -> Option<()> {
        self.slot(id, true)?.set(module).ok()
    }
}

#[derive(Default)]
pub(super) struct ModuleGraph {
    /// The batch generation whose files this graph observed.
    epoch: u64,
    ids: Mutex<FxHashMap<PathBuf, ModuleId>>,
    table: ModuleTable,
    /// The module a component's own import resolves to, by importing
    /// directory and then specifier.
    entries: Mutex<FxHashMap<PathBuf, FxHashMap<String, EntryCell>>>,
    /// Module ids the kept walks hold, and how many they may hold.
    kept_ids: AtomicUsize,
    kept_ids_limit: usize,
}

impl ModuleGraph {
    pub(super) fn new(epoch: u64) -> Self {
        Self::keeping(epoch, KEPT_WALK_IDS)
    }

    /// A graph whose kept walks hold at most `kept_ids_limit` module ids.
    pub(super) fn keeping(epoch: u64, kept_ids_limit: usize) -> Self {
        Self {
            epoch,
            kept_ids_limit,
            ..Self::default()
        }
    }

    pub(super) fn module(&self, id: ModuleId) -> Option<&Module> {
        self.table.get(id)
    }

    /// The summary a walk of this graph already read for `id`.
    pub(super) fn summary(&self, id: ModuleId) -> Option<&FileTypeSummary> {
        Some(&self.module(id)?.facts.get()?.summary)
    }

    fn intern(&self, path: PathBuf) -> Option<ModuleId> {
        count(Step::SharedLock, 1);
        let mut ids = self.ids.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(id) = ids.get(&path) {
            return Some(*id);
        }
        let id = ModuleId(u32::try_from(ids.len()).ok()?);
        self.table.insert(
            id,
            Module {
                key: path_key(&path),
                path: path.clone(),
                facts: Attempted::default(),
                closures: Mutex::default(),
            },
        )?;
        ids.insert(path, id);
        Some(id)
    }

    /// Resolve `specifier` as written in `importer`.
    pub(super) fn resolve(
        &self,
        importer: &Path,
        specifier: &str,
        project: Option<&Project>,
    ) -> Option<ModuleId> {
        self.intern(resolve_import_path_with_project(
            importer, specifier, project, self.epoch,
        )?)
    }

    /// The module a component in `importer`'s directory imports as
    /// `specifier`, resolved once for every component of that directory.
    pub(super) fn entry(
        &self,
        importer: &Path,
        specifier: &str,
        project: Option<&Project>,
    ) -> Option<ModuleId> {
        let directory = importer.parent()?;
        let cell = {
            count(Step::SharedLock, 1);
            let mut entries = self.entries.lock().unwrap_or_else(PoisonError::into_inner);
            if !entries.contains_key(directory) {
                entries.insert(directory.to_path_buf(), FxHashMap::default());
            }
            let specifiers = entries.get_mut(directory)?;
            match specifiers.get(specifier) {
                Some(cell) => Arc::clone(cell),
                None => Arc::clone(specifiers.entry(specifier.into()).or_default()),
            }
        };
        *cell.get_or_init(|| self.resolve(importer, specifier, project))
    }

    /// The module `dependency` of `module` resolves to, probed once.
    pub(super) fn target(
        &self,
        module: &Module,
        dependency: &TypeDependency,
        edge: &Edge,
        project: Option<&Project>,
    ) -> Option<ModuleId> {
        *edge
            .target
            .get_or_init(|| self.resolve(&module.path, dependency.specifier(), project))
    }

    /// Whether other workers may be walking this graph.
    pub(super) fn is_shared(&self) -> bool {
        self.epoch != NO_EPOCH
    }

    /// Resolve `edge` and read its target now, unless a worker already has or
    /// is about to. A walk calls this for every edge it will follow from a
    /// module before it follows the first, so the workers that walk the
    /// module together each take other edges. The walk itself then finds its
    /// targets read, or waits for the one worker reading them.
    pub(super) fn read_ahead(
        &self,
        module: &Module,
        dependency: &TypeDependency,
        edge: &Edge,
        project: Option<&Project>,
    ) {
        if edge.target.get().is_some() || edge.taken.swap(true, Ordering::AcqRel) {
            return;
        }
        if let Some(target) = self
            .target(module, dependency, edge, project)
            .and_then(|id| self.module(id))
        {
            target.facts();
        }
    }

    /// [`Self::read_ahead`] for every one of `edges`. A wide module, such as
    /// a star barrel, has its unread targets read by a few scoped threads:
    /// each target is still probed on every compile outside a held window,
    /// so the probes of one standalone compile overlap instead of queueing.
    /// The threads are not the batch's pool, and they take no walk's lock,
    /// so a worker waiting for them cannot be handed a walk it is inside.
    pub(super) fn read_ahead_all(
        &self,
        module: &Module,
        edges: &[(&TypeDependency, &Edge)],
        project: Option<&Project>,
    ) {
        let unread: Vec<_> = edges
            .iter()
            .filter(|(_, edge)| edge.target.get().is_none() && !edge.taken.load(Ordering::Acquire))
            .collect();
        let threads = match unread.len() / READ_AHEAD_PER_THREAD {
            0 | 1 => 1,
            wide => read_ahead_threads().min(wide),
        };
        if threads <= 1 {
            for (dependency, edge) in edges {
                self.read_ahead(module, dependency, edge, project);
            }
            return;
        }
        let next = AtomicUsize::new(0);
        let drain = || {
            while let Some((dependency, edge)) = unread.get(next.fetch_add(1, Ordering::Relaxed)) {
                self.read_ahead(module, dependency, edge, project);
            }
        };
        std::thread::scope(|scope| {
            // A helper the system cannot start leaves its share to the others.
            let helpers: Vec<_> = (1..threads)
                .map_while(|_| {
                    std::thread::Builder::new()
                        .spawn_scoped(scope, || {
                            drain();
                            work::hand_off()
                        })
                        .ok()
                })
                .collect();
            drain();
            for helper in helpers {
                match helper.join() {
                    Ok(work) => work::receive(work),
                    Err(panic) => std::panic::resume_unwind(panic),
                }
            }
        });
    }

    /// The walk from `module` for `requested`, computed once for every worker
    /// that asks. Only this entry point waits for a walk: traversal and export
    /// resolution use module facts and edges directly, so import cycles never
    /// wait for another closure.
    ///
    /// A walk that met a module it could not read is used by its caller and
    /// not kept, and neither is a walk the graph has no room for.
    pub(super) fn closure(
        &self,
        module: ModuleId,
        requested: &RequestedExports,
        project: Option<&Project>,
    ) -> Option<Arc<TypeClosure>> {
        let key = requested.canonical();
        let cell = {
            count(Step::SharedLock, 1);
            let mut closures = self
                .module(module)?
                .closures
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            match closures.get(&key) {
                Some(cell) => Arc::clone(cell),
                None => Arc::clone(closures.entry(key).or_default()),
            }
        };
        if let Some(kept) = cell.walk.get() {
            return Some(Arc::clone(kept));
        }
        if cell.unretained.load(Ordering::Relaxed)
            || self.kept_ids.load(Ordering::Relaxed) >= self.kept_ids_limit
        {
            // No retained walk can satisfy a waiting caller. Preserve parallel
            // traversal when the graph is already at its memory limit.
            return Some(Arc::new(TypeClosure::walk(
                self, module, requested, project,
            )));
        }
        let walk = || Arc::new(TypeClosure::walk(self, module, requested, project));
        let retain = |walked: Arc<TypeClosure>| {
            if !walked.complete {
                cell.parallel_retry.store(true, Ordering::Relaxed);
                return Err(walked);
            }
            let ids = walked.modules.len() + walked.files.len();
            let kept = self.kept_ids.fetch_add(ids, Ordering::Relaxed);
            if kept.saturating_add(ids) > self.kept_ids_limit {
                self.kept_ids.fetch_sub(ids, Ordering::Relaxed);
                cell.unretained.store(true, Ordering::Relaxed);
                return Err(walked);
            }
            Ok(walked)
        };
        let attempt = cell.walk.get_or_attempt(|| {
            if cell.unretained.load(Ordering::Relaxed)
                || cell.parallel_retry.load(Ordering::Relaxed)
            {
                // A caller may have queued before an incomplete or oversized
                // attempt finished. Release the lock before retrying its walk.
                return Err(None);
            }
            retain(walk()).map_err(Some)
        });
        Some(match attempt {
            Ok(kept) => Arc::clone(kept),
            Err(Some(walked)) => walked,
            Err(None) => {
                let walked = walk();
                if cell.unretained.load(Ordering::Relaxed) || !walked.complete {
                    return Some(walked);
                }
                // A formerly unreadable module may now be available. Only
                // publication is serialized; competing retries walk in parallel.
                cell.walk
                    .get_or_attempt(|| retain(walked))
                    .map_or_else(|walked| walked, Arc::clone)
            }
        })
    }
}

/// The graph of one resolution context in one batch generation.
struct Window {
    epoch: u64,
    revision: Option<[u8; 32]>,
    graph: Arc<ModuleGraph>,
}

#[derive(Default)]
struct Windows {
    /// Resolution without a project.
    unconfigured: Option<Window>,
    /// Resolution through a project, by its config path.
    projects: FxHashMap<PathBuf, Option<Window>>,
}

static WINDOWS: LazyLock<Mutex<Windows>> = LazyLock::new(Mutex::default);

/// The graph every worker of batch generation `epoch` shares for `project`,
/// or `None` when this compile must walk a graph of its own: outside a batch,
/// or when the slot already belongs to a newer generation or to another
/// revision of the same project.
pub(super) fn shared(project: Option<&Project>, epoch: u64) -> Option<Arc<ModuleGraph>> {
    if epoch == NO_EPOCH {
        return None;
    }
    let revision = project.map(|project| project.revision);
    count(Step::SharedLock, 1);
    let mut windows = WINDOWS.lock().unwrap_or_else(PoisonError::into_inner);
    let slot = match project {
        None => &mut windows.unconfigured,
        Some(project) => {
            if !windows.projects.contains_key(&project.config) {
                windows.projects.insert(project.config.clone(), None);
            }
            windows.projects.get_mut(&project.config)?
        }
    };
    if let Some(window) = slot.as_ref() {
        if window.epoch == epoch && window.revision == revision {
            return Some(Arc::clone(&window.graph));
        }
        if window.epoch >= epoch {
            return None;
        }
    }
    let graph = Arc::new(ModuleGraph::new(epoch));
    let retired = slot.replace(Window {
        epoch,
        revision,
        graph: Arc::clone(&graph),
    });
    // Free the previous generation's modules after releasing the lock.
    drop(windows);
    drop(retired);
    Some(graph)
}

/// Drop every shared graph once no batch is open: the files they observed are
/// no longer held stable.
pub(in crate::script::context) fn retire() {
    let retired = std::mem::take(&mut *WINDOWS.lock().unwrap_or_else(PoisonError::into_inner));
    drop(retired);
}
