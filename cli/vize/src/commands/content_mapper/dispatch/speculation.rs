//! Speculative transforms. When a command-line check opens a project, the
//! project's own `.vue` inputs are transformed in the background, behind
//! every host request. TypeScript discovers a program's files through
//! imports, one loader round at a time, and each round waits for its
//! transforms; a prefetched transform is answered at once.
//!
//! A request reuses a prefetched reply only for the same open project, file
//! name and diagnostic-code negotiation, with content byte-identical to what
//! the speculative transform read from disk, and only within the window in
//! which overlapping transforms already share imported type modules. A request
//! for one still running waits for it instead of transforming the file again.
//! Everything else, such as an unsaved buffer, takes the ordinary path.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde_json::Value;
use vize_shared_lib::{FxHashMap, String as CompactString};

/// Most `.vue` inputs one opened project prefetches.
pub(super) const MAX_PROJECT_FILES: usize = 4096;

/// Most prefetched reply bytes held for requests, across projects.
pub(super) const MAX_READY_BYTES: usize = 64 * 1024 * 1024;

/// Prefetched replies of every open project, transformed with that
/// project's settings `S`.
pub(super) struct Speculation<S> {
    state: Mutex<Cache<S>>,
    /// A reply read its file this long ago or longer is never reused.
    max_age: Duration,
    max_ready_bytes: usize,
    max_project_files: usize,
    /// Requests answered by a speculative transform.
    served: AtomicUsize,
}

struct Cache<S> {
    projects: FxHashMap<CompactString, Project<S>>,
    next_token: u64,
    ready_bytes: usize,
    /// Every stored reply in the order it was stored, oldest first. A reply
    /// a request took or a project change dropped stays listed until it
    /// would have aged out, and is then skipped.
    stored: VecDeque<Stored>,
}

/// Where one stored reply lives, and when its file was read.
struct Stored {
    read_at: Instant,
    handle: CompactString,
    token: u64,
    file_name: CompactString,
}

struct Project<S> {
    /// Which `openProject` the entries belong to.
    token: u64,
    code_selectors: bool,
    /// Known once `openProject` resolved, which the input listing overlaps.
    settings: Option<S>,
    /// Inputs listed before the settings were known.
    unconfigured: Vec<CompactString>,
    files: FxHashMap<CompactString, Entry>,
}

/// Prefetched inputs to transform now, with their project's settings.
pub(super) type Batch<S> = Option<(S, Vec<CompactString>)>;

enum Entry {
    /// Waiting for a worker; a request takes the ordinary path and drops it.
    Queued,
    /// A request already took this file, so it is not prefetched. A request
    /// that arrives before its project's inputs are listed marks it so.
    Requested,
    Running {
        content: CompactString,
        read_at: Instant,
        waiters: Vec<Waiter>,
    },
    Ready {
        content: CompactString,
        read_at: Instant,
        /// The reply frame, encoded for `id: null`.
        frame: Vec<u8>,
    },
}

/// A request answered by a speculative transform that was still running.
#[derive(Debug, PartialEq)]
pub(super) struct Waiter {
    pub(super) seq: u64,
    pub(super) id: Value,
}

/// One prefetched file of one `openProject`.
pub(super) struct Ticket {
    pub(super) handle: CompactString,
    pub(super) token: u64,
    pub(super) file_name: CompactString,
}

/// What a transform request found.
#[derive(Debug, PartialEq)]
pub(super) enum Claim {
    /// The prefetched reply frame, encoded for `id: null`.
    Ready(Vec<u8>),
    /// The request waits for the running transform.
    Waiting,
    /// Transform as usual.
    Miss,
}

impl<S: Clone> Speculation<S> {
    pub(super) fn new(max_age: Duration, max_ready_bytes: usize, max_project_files: usize) -> Self {
        Self {
            state: Mutex::new(Cache {
                projects: FxHashMap::default(),
                next_token: 0,
                ready_bytes: 0,
                stored: VecDeque::new(),
            }),
            max_age,
            max_ready_bytes,
            max_project_files,
            served: AtomicUsize::new(0),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Cache<S>> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Start prefetching for a project being opened, replacing whatever an
    /// earlier open of the same handle left. `None` when nothing may be
    /// prefetched. Other projects' entries are left alone, so an open costs
    /// the same however many projects came before it; replies age out as
    /// new ones are stored.
    pub(super) fn open(&self, handle: &str, code_selectors: bool) -> Option<u64> {
        let mut cache = self.lock();
        let replaced = cache.forget(handle);
        let token = (self.max_project_files != 0).then(|| {
            cache.next_token += 1;
            let token = cache.next_token;
            cache.projects.insert(
                handle.into(),
                Project {
                    token,
                    code_selectors,
                    settings: None,
                    unconfigured: Vec::new(),
                    files: FxHashMap::default(),
                },
            );
            token
        });
        // The replaced entries, and their replies, are freed after unlocking.
        drop(cache);
        drop(replaced);
        token
    }

    pub(super) fn close(&self, handle: &str) {
        let closed = self.lock().forget(handle);
        drop(closed);
    }

    /// Queue the listed `files` of the project opened as `token`. They are
    /// handed back to transform once the project's settings are known.
    pub(super) fn plan(
        &self,
        handle: &str,
        token: u64,
        files: impl IntoIterator<Item = CompactString>,
    ) -> Batch<S> {
        let mut cache = self.lock();
        let project = cache.project_mut(handle, token)?;
        let mut planned = Vec::new();
        for file in files {
            if planned.len() == self.max_project_files {
                break;
            }
            if let std::collections::hash_map::Entry::Vacant(slot) =
                project.files.entry(file.clone())
            {
                slot.insert(Entry::Queued);
                planned.push(file);
            }
        }
        match &project.settings {
            Some(settings) => Some((settings.clone(), planned)),
            None => {
                project.unconfigured = planned;
                None
            }
        }
    }

    /// Record the resolved settings of the project opened as `token`, and
    /// hand back whatever was listed before them.
    pub(super) fn configure(&self, handle: &str, token: u64, settings: &S) -> Batch<S> {
        let mut cache = self.lock();
        let project = cache.project_mut(handle, token)?;
        project.settings = Some(settings.clone());
        let listed = std::mem::take(&mut project.unconfigured);
        (!listed.is_empty()).then(|| (settings.clone(), listed))
    }

    /// Whether `ticket` still waits for a worker, so its file is worth reading.
    pub(super) fn queued(&self, ticket: &Ticket) -> bool {
        matches!(self.lock().entry_mut(ticket), Some(Entry::Queued))
    }

    /// Mark `ticket` running on `content` read from disk. `false` when a
    /// request or a project change took it meanwhile.
    pub(super) fn start(&self, ticket: &Ticket, content: &CompactString) -> bool {
        let mut cache = self.lock();
        let Some(entry @ Entry::Queued) = cache.entry_mut(ticket) else {
            return false;
        };
        *entry = Entry::Running {
            content: content.clone(),
            read_at: Instant::now(),
            waiters: Vec::new(),
        };
        true
    }

    /// Drop a queued ticket whose file cannot be read.
    pub(super) fn abandon(&self, ticket: &Ticket) {
        let mut cache = self.lock();
        if let Some(project) = cache.project_mut(&ticket.handle, ticket.token)
            && matches!(project.files.get(&ticket.file_name), Some(Entry::Queued))
        {
            project.files.remove(&ticket.file_name);
        }
    }

    /// Record the reply of a finished ticket (`None` when it failed). The
    /// requests waiting for it take the entry and get the reply back; without
    /// any, the reply is kept while the memory budget allows.
    pub(super) fn finish(
        &self,
        ticket: &Ticket,
        frame: Option<Vec<u8>>,
    ) -> (Vec<Waiter>, Option<Vec<u8>>) {
        let mut cache = self.lock();
        let Some(project) = cache.project_mut(&ticket.handle, ticket.token) else {
            return (Vec::new(), None);
        };
        if !matches!(
            project.files.get(&ticket.file_name),
            Some(Entry::Running { .. })
        ) {
            return (Vec::new(), None);
        }
        let Some(Entry::Running {
            content,
            read_at,
            waiters,
        }) = project.files.remove(&ticket.file_name)
        else {
            return (Vec::new(), None);
        };
        if !waiters.is_empty() {
            return (waiters, frame);
        }
        let Some(frame) = frame else {
            return (Vec::new(), None);
        };
        let length = frame.len();
        let stale = cache.sweep(self.max_age);
        let rejected = if cache.ready_bytes + length <= self.max_ready_bytes
            && let Some(project) = cache.project_mut(&ticket.handle, ticket.token)
        {
            project.files.insert(
                ticket.file_name.clone(),
                Entry::Ready {
                    content,
                    read_at,
                    frame,
                },
            );
            None
        } else {
            Some(frame)
        };
        if rejected.is_none() {
            cache.ready_bytes += length;
            cache.stored.push_back(Stored {
                read_at,
                handle: ticket.handle.clone(),
                token: ticket.token,
                file_name: ticket.file_name.clone(),
            });
        }
        // Stale and rejected replies are freed after unlocking.
        drop(cache);
        drop((stale, rejected));
        (Vec::new(), None)
    }

    /// Look up a transform request. A queued, stale or different entry is
    /// dropped and the request transforms as usual; a running one on other
    /// content keeps running.
    pub(super) fn claim(
        &self,
        handle: &str,
        file_name: &str,
        content: &str,
        code_selectors: bool,
        seq: u64,
        id: &Value,
    ) -> Claim {
        let mut cache = self.lock();
        let Cache {
            projects,
            ready_bytes,
            ..
        } = &mut *cache;
        let Some(project) = projects
            .get_mut(handle)
            .filter(|project| project.code_selectors == code_selectors)
        else {
            return Claim::Miss;
        };
        if let Some(Entry::Running {
            content: read,
            read_at,
            waiters,
        }) = project.files.get_mut(file_name)
        {
            if read != content || read_at.elapsed() >= self.max_age {
                return Claim::Miss;
            }
            waiters.push(Waiter {
                seq,
                id: id.clone(),
            });
            self.served.fetch_add(1, Ordering::Relaxed);
            return Claim::Waiting;
        }
        // Whatever this request finds, its file is never prefetched again.
        let Some(Entry::Ready {
            content: read,
            read_at,
            frame,
        }) = project.files.insert(file_name.into(), Entry::Requested)
        else {
            return Claim::Miss;
        };
        *ready_bytes -= frame.len();
        if read != content || read_at.elapsed() >= self.max_age {
            return Claim::Miss;
        }
        self.served.fetch_add(1, Ordering::Relaxed);
        Claim::Ready(frame)
    }

    #[cfg(test)]
    pub(super) fn served(&self) -> usize {
        self.served.load(Ordering::Relaxed)
    }

    /// Whether a prefetched reply for `file_name` waits for a request.
    #[cfg(test)]
    pub(super) fn ready(&self, handle: &str, file_name: &str) -> bool {
        self.lock().projects.get(handle).is_some_and(|project| {
            matches!(project.files.get(file_name), Some(Entry::Ready { .. }))
        })
    }

    /// Whether `handle` is prefetching.
    #[cfg(test)]
    pub(super) fn tracks(&self, handle: &str) -> bool {
        self.lock().projects.contains_key(handle)
    }

    #[cfg(test)]
    pub(super) fn ready_bytes(&self) -> usize {
        self.lock().ready_bytes
    }
}

impl<S> Cache<S> {
    fn project_mut(&mut self, handle: &str, token: u64) -> Option<&mut Project<S>> {
        self.projects
            .get_mut(handle)
            .filter(|project| project.token == token)
    }

    fn entry_mut(&mut self, ticket: &Ticket) -> Option<&mut Entry> {
        self.project_mut(&ticket.handle, ticket.token)?
            .files
            .get_mut(&ticket.file_name)
    }

    /// Take `handle`'s project out of the cache. The caller frees it, after
    /// releasing the lock.
    #[must_use]
    fn forget(&mut self, handle: &str) -> Option<Project<S>> {
        let project = self.projects.remove(handle)?;
        for entry in project.files.values() {
            if let Entry::Ready { frame, .. } = entry {
                self.ready_bytes -= frame.len();
            }
        }
        Some(project)
    }

    /// Take out the replies too old to serve any request, oldest first, until
    /// the oldest one left is still fresh. The caller frees them, after
    /// releasing the lock. One clock read, and nothing to do while no reply
    /// is held.
    #[must_use]
    fn sweep(&mut self, max_age: Duration) -> Vec<Vec<u8>> {
        let mut stale = Vec::new();
        if self.stored.is_empty() {
            return stale;
        }
        let now = Instant::now();
        while let Some(oldest) = self.stored.front()
            && now.saturating_duration_since(oldest.read_at) >= max_age
        {
            let Some(Stored {
                read_at,
                handle,
                token,
                file_name,
            }) = self.stored.pop_front()
            else {
                break;
            };
            let Some(project) = self.project_mut(&handle, token) else {
                continue;
            };
            if matches!(
                project.files.get(&file_name),
                Some(Entry::Ready { read_at: stored, .. }) if *stored == read_at
            ) && let Some(Entry::Ready { frame, .. }) = project.files.remove(&file_name)
            {
                self.ready_bytes -= frame.len();
                stale.push(frame);
            }
        }
        stale
    }
}
