//! Dependency names shared only for one native batch call.

#![expect(
    clippy::disallowed_types,
    reason = "one call shares immutable path data without retaining its graph"
)]

use std::hash::{Hash, Hasher};
use std::sync::{Arc, Mutex, PoisonError, Weak};

use vize_carton::{FxHashMap, String};

use super::closure::TypeClosure;
use super::modules::ModuleGraph;

type NameCell = Arc<Mutex<Weak<Vec<String>>>>;

/// The names one call materializes from its immutable module closures.
///
/// Its constructor is private: use [`with_batch_dependency_names`]. Returned
/// path products own strings, rather than borrowing this context or a graph.
#[doc(hidden)]
pub struct BatchDependencyNames {
    entries: Mutex<FxHashMap<ClosureIdentity, NameCell>>,
    limit: usize,
}

/// Supply a dependency-name context that cannot escape this call by reference.
/// The existing type-resolution window determines filesystem stability.
#[doc(hidden)]
pub fn with_batch_dependency_names<R>(
    input_files: usize,
    call: impl for<'scope> FnOnce(&'scope BatchDependencyNames) -> R,
) -> R {
    let names = BatchDependencyNames {
        entries: Mutex::new(FxHashMap::default()),
        // One small slot per input bounds metadata even when a single script
        // imports many distinct closures. Admission never skips any output.
        limit: input_files,
    };
    call(&names)
}

/// A weak key keeps its allocation identity from being reused, without keeping
/// the closure's declarations, module graph, source or project alive.
struct ClosureIdentity(Weak<TypeClosure>);

impl PartialEq for ClosureIdentity {
    fn eq(&self, other: &Self) -> bool {
        Weak::ptr_eq(&self.0, &other.0)
    }
}

impl Eq for ClosureIdentity {}

impl Hash for ClosureIdentity {
    fn hash<H: Hasher>(&self, state: &mut H) {
        self.0.as_ptr().hash(state);
    }
}

impl BatchDependencyNames {
    pub(super) fn module_names(
        &self,
        graph: &ModuleGraph,
        closure: &Arc<TypeClosure>,
    ) -> Arc<Vec<String>> {
        let entry = {
            let mut entries = self.entries.lock().unwrap_or_else(PoisonError::into_inner);
            let key = ClosureIdentity(Arc::downgrade(closure));
            if let Some(entry) = entries.get(&key) {
                Some(Arc::clone(entry))
            } else if entries.len() < self.limit {
                let entry = Arc::new(Mutex::new(Weak::new()));
                entries.insert(key, Arc::clone(&entry));
                Some(entry)
            } else {
                None
            }
        };
        let materialize = || {
            Arc::new(
                closure
                    .files
                    .iter()
                    .filter_map(|id| Some(graph.module(*id)?.key.clone()))
                    .collect(),
            )
        };
        let Some(entry) = entry else {
            return materialize();
        };
        // This holds no map lock and performs no I/O, graph walk or recursive
        // request. Poison recovery lets another caller retry after a panic.
        let mut previous = entry.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(names) = previous.upgrade() {
            return names;
        }
        let names = materialize();
        // Failed component compiles can drop their path data immediately;
        // neither the context nor a failed producer keeps it alive.
        *previous = Arc::downgrade(&names);
        names
    }
}

/// Immutable module names together with each component's own sorted inputs.
/// Existing owned APIs materialize their ordinary independent vectors.
#[doc(hidden)]
#[derive(Clone, Default)]
pub struct SharedDependencyPaths {
    chunks: Vec<Arc<Vec<String>>>,
    owned: Vec<String>,
}

impl SharedDependencyPaths {
    pub(super) fn push_chunk(&mut self, names: Arc<Vec<String>>) {
        if !names.is_empty() && !self.chunks.iter().any(|old| Arc::ptr_eq(old, &names)) {
            self.chunks.push(names);
        }
    }

    pub(crate) fn extend_owned(&mut self, names: Vec<String>) {
        self.owned.extend(names);
        self.owned.sort();
        self.owned.dedup();
    }

    pub(crate) fn extend(&mut self, other: Self) {
        for names in other.chunks {
            self.push_chunk(names);
        }
        self.extend_owned(other.owned);
    }

    /// Whether this product has any dependency names.
    pub fn is_empty(&self) -> bool {
        self.owned.is_empty() && self.chunks.iter().all(|names| names.is_empty())
    }

    /// Sorted, distinct names without copying the strings they reference.
    pub fn iter(&self) -> impl Iterator<Item = &str> {
        let mut sources: Vec<_> = self.chunks.iter().map(|names| names.iter()).collect();
        if !self.owned.is_empty() {
            sources.push(self.owned.iter());
        }
        let heads = sources.iter_mut().map(Iterator::next).collect();
        PathMerge {
            sources,
            heads,
            previous: None,
        }
    }

    /// Materialize the ordinary owned representation at a Rust API boundary.
    pub fn into_owned(self) -> Vec<String> {
        if self.chunks.is_empty() {
            return self.owned;
        }
        self.iter().map(Into::into).collect()
    }

    /// Move the independent inputs and immutable chunks to the native boundary.
    pub fn into_parts(self) -> (Vec<Arc<Vec<String>>>, Vec<String>) {
        (self.chunks, self.owned)
    }
}

#[cfg(test)]
mod tests;

struct PathMerge<'a> {
    sources: Vec<std::slice::Iter<'a, String>>,
    heads: Vec<Option<&'a String>>,
    previous: Option<&'a str>,
}

impl<'a> Iterator for PathMerge<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            let (index, name) = self
                .heads
                .iter()
                .enumerate()
                .filter_map(|(index, name)| Some((index, (*name)?)))
                .min_by(|(_, left), (_, right)| left.cmp(right))?;
            *self.heads.get_mut(index)? = self.sources.get_mut(index)?.next();
            let name = name.as_str();
            if self.previous != Some(name) {
                self.previous = Some(name);
                return Some(name);
            }
        }
    }
}
