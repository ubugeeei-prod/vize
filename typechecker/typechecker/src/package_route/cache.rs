use std::path::{Path, PathBuf};

use vize_carton::{FxHashMap, String};

use super::search::PackageSearchCache;
use super::stamp::{
    InputStamp, InputStampCache, stamp_paths, stamp_paths_with_cache, stamps_are_current,
    stamps_are_current_with_cache,
};
use super::{
    PackagePathCache, PackageResolutionContext, PackageRoute, PackageRouteMetrics,
    PackageSourceOptions, logical_absolute, lookup_uncached,
};
pub use lookup::PackageRouteLookup;

mod concurrent;
mod lookup;
#[cfg(feature = "native")]
mod reachability;
#[cfg(feature = "native")]
use reachability::ReachabilityCacheKey;

type ResolutionKey = (
    PathBuf,
    String,
    PackageSourceOptions,
    PackageResolutionContext,
);

const RESOLUTION_CACHE_CAPACITY: usize = 2_048;

#[derive(Clone, Default)]
pub struct PackageRouteResolver {
    // One cache identity is deliberately shared by CLI, Corsa, Maestro, and
    // persistent check-server consumers. A scoped reference cannot outlive
    // those independently owned sessions.
    #[expect(clippy::disallowed_types, reason = "shared across threads")]
    state: std::sync::Arc<std::sync::Mutex<PackageRouteResolverState>>,
}

#[derive(Default)]
struct PackageRouteResolverState {
    resolutions: FxHashMap<ResolutionKey, CachedPackageRouteLookup>,
    #[cfg(feature = "native")]
    reachability: FxHashMap<ReachabilityCacheKey, reachability::CachedReachability>,
    search: PackageSearchCache,
    canonical_paths: PackagePathCache,
    stamp_snapshots: InputStampCache,
    validation_epoch: u64,
    /// Search and path caches lent to concurrent misses, so overlapping
    /// lookups keep manifest reads and realpaths across frontiers.
    concurrent_caches: Vec<concurrent::ConcurrentLookupCaches>,
    /// Bumped on every epoch entry, including a restored one, so a lent cache
    /// resets exactly when the shared caches do.
    epoch_generation: u64,
    /// Monotonic source of epoch ids, so a restored or later epoch never
    /// reuses an id that cached entries were already marked with.
    epoch_clock: u64,
    scope_depth: u32,
    scope_restore_epoch: u64,
    cache_hits: u64,
    cache_misses: u64,
    refresh_considered_routes: u64,
    refresh_affected_routes: u64,
    last_refresh_considered_routes: u64,
    last_refresh_affected_routes: u64,
    last_refresh_total_routes: u64,
    clock: u64,
    resolution_evictions: u64,
    reachability_checks: u64,
    reachability_budget_exceeded: u64,
    last_reachability_files: u64,
    last_reachability_bytes: u64,
    last_reachability_edges: u64,
    last_reachability_parses: u64,
    last_reachability_packages: u64,
}

impl PackageRouteResolverState {
    fn start_validation_epoch(&mut self) {
        self.epoch_clock = self.epoch_clock.wrapping_add(1).max(1);
        self.enter_validation_epoch(self.epoch_clock);
    }

    fn enter_validation_epoch(&mut self, epoch: u64) {
        self.validation_epoch = epoch;
        self.epoch_generation = self.epoch_generation.wrapping_add(1);
        self.canonical_paths.clear();
        self.stamp_snapshots.clear();
        self.search.enter_validation_epoch(epoch);
    }
}

/// Ends a [`PackageRouteResolver::validation_scope`] and restores the epoch
/// that was active before it, with fresh stamp snapshots.
#[must_use = "the scope ends when this guard drops"]
pub struct PackageRouteValidationScope {
    resolver: PackageRouteResolver,
}

impl Drop for PackageRouteValidationScope {
    fn drop(&mut self) {
        let mut state = self
            .resolver
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        state.scope_depth = state.scope_depth.saturating_sub(1);
        if state.scope_depth == 0 {
            let restore = state.scope_restore_epoch;
            state.enter_validation_epoch(restore);
        }
    }
}

struct CachedPackageRouteLookup {
    lookup: PackageRouteLookup,
    stamps: Vec<InputStamp>,
    last_used: u64,
    last_validated_epoch: u64,
}

impl PackageRouteResolver {
    pub fn begin_validation_epoch(&mut self) {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        state.start_validation_epoch();
    }

    /// Validate each route input at most once until the guard drops. Editor
    /// preparation looks up the same manifests and links many times; outside
    /// a scope every cached lookup re-reads its inputs. Nested and concurrent
    /// scopes share the outermost epoch.
    pub fn validation_scope(&self) -> PackageRouteValidationScope {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if state.scope_depth == 0 {
            state.scope_restore_epoch = state.validation_epoch;
            state.start_validation_epoch();
        }
        state.scope_depth += 1;
        PackageRouteValidationScope {
            resolver: self.clone(),
        }
    }

    /// Derive one importer occurrence context through the resolver-owned
    /// manifest cache. The returned inputs join the binding's reverse index.
    pub fn resolution_context(
        &mut self,
        importer: &Path,
        occurrence_mode: super::PackageResolutionMode,
        module_resolution: Option<&str>,
        module: Option<&str>,
        active_conditions: impl IntoIterator<Item = impl Into<String>>,
    ) -> (PackageResolutionContext, Vec<PathBuf>) {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        resolution_context_from_search(
            importer,
            occurrence_mode,
            module_resolution,
            module,
            active_conditions,
            &mut state.search,
        )
    }

    pub fn resolve(
        &mut self,
        importer_dir: &Path,
        specifier: &str,
        options: PackageSourceOptions,
    ) -> Option<PackageRoute> {
        self.lookup(importer_dir, specifier, options).route
    }

    /// Resolve a route while retaining every positive or negative filesystem
    /// input consulted. Editor caches and reverse indexes use these paths to
    /// observe a package link or manifest created after an unresolved open.
    pub fn lookup(
        &mut self,
        importer_dir: &Path,
        specifier: &str,
        options: PackageSourceOptions,
    ) -> PackageRouteLookup {
        self.lookup_with_context(importer_dir, specifier, options, Default::default())
    }

    pub fn lookup_with_context(
        &mut self,
        importer_dir: &Path,
        specifier: &str,
        options: PackageSourceOptions,
        context: PackageResolutionContext,
    ) -> PackageRouteLookup {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        // Key on the logical importer directory: resolution walks the logical
        // ancestors, so two importer directories that share a canonical path
        // through a package symlink still see different `node_modules` chains.
        let logical_importer_dir = logical_absolute(importer_dir);
        let key = (
            logical_importer_dir.clone(),
            specifier.into(),
            options,
            context,
        );
        let validation_epoch = state.validation_epoch;
        let cached_entry = state.resolutions.get(&key).map(|cached| {
            (
                cached.last_validated_epoch,
                cached.stamps.clone(),
                cached.lookup.clone(),
            )
        });
        let cached = cached_entry.and_then(|(last_validated_epoch, stamps, lookup)| {
            let current = validation_epoch != 0 && last_validated_epoch == validation_epoch
                || if validation_epoch == 0 {
                    stamps_are_current(&stamps)
                } else {
                    stamps_are_current_with_cache(&stamps, &mut state.stamp_snapshots)
                };
            if current {
                if validation_epoch != 0
                    && let Some(cached) = state.resolutions.get_mut(&key)
                {
                    cached.last_validated_epoch = validation_epoch;
                }
                Some(lookup)
            } else {
                None
            }
        });
        if let Some(cached) = cached {
            state.clock = state.clock.wrapping_add(1);
            let clock = state.clock;
            if let Some(entry) = state.resolutions.get_mut(&key) {
                entry.last_used = clock;
            }
            state.cache_hits += 1;
            return cached;
        }
        state.cache_misses += 1;
        state.resolutions.remove(&key);
        if state.validation_epoch == 0 {
            state.canonical_paths.clear();
        }
        let mut canonical_paths = std::mem::take(&mut state.canonical_paths);
        let lookup = lookup_uncached(
            &logical_importer_dir,
            specifier,
            options,
            &key.3,
            &mut state.search,
            &mut canonical_paths,
        );
        state.canonical_paths = canonical_paths;
        let stamps = if state.validation_epoch == 0 {
            stamp_paths(&lookup.invalidation_paths)
        } else {
            let state = &mut *state;
            stamp_paths_with_cache(
                &lookup.invalidation_paths,
                &mut state.stamp_snapshots,
                Some(&mut state.canonical_paths),
            )
        };
        if state.resolutions.len() >= RESOLUTION_CACHE_CAPACITY {
            let oldest = state
                .resolutions
                .iter()
                .min_by_key(|(_, cached)| cached.last_used)
                .map(|(key, _)| key.clone());
            if let Some(oldest) = oldest {
                state.resolutions.remove(&oldest);
                state.resolution_evictions += 1;
            }
        }
        state.clock = state.clock.wrapping_add(1);
        let clock = state.clock;
        let validation_epoch = state.validation_epoch;
        state.resolutions.insert(
            key,
            CachedPackageRouteLookup {
                lookup: lookup.clone(),
                stamps,
                last_used: clock,
                last_validated_epoch: validation_epoch,
            },
        );
        lookup
    }

    pub fn clear(&mut self) {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        state.resolutions.clear();
        #[cfg(feature = "native")]
        state.reachability.clear();
        state.search.clear();
        state.canonical_paths.clear();
        state.concurrent_caches.clear();
        state.stamp_snapshots.clear();
        state.validation_epoch = 0;
        state.cache_hits = 0;
        state.cache_misses = 0;
        state.refresh_considered_routes = 0;
        state.refresh_affected_routes = 0;
        state.last_refresh_considered_routes = 0;
        state.last_refresh_affected_routes = 0;
        state.last_refresh_total_routes = 0;
        state.clock = 0;
        state.resolution_evictions = 0;
        state.reachability_checks = 0;
        state.reachability_budget_exceeded = 0;
        state.last_reachability_files = 0;
        state.last_reachability_bytes = 0;
        state.last_reachability_edges = 0;
        state.last_reachability_parses = 0;
        state.last_reachability_packages = 0;
    }

    #[cfg(feature = "native")]
    pub(crate) fn record_reachability_work(
        &mut self,
        files: usize,
        bytes: usize,
        edges: usize,
        parses: usize,
        packages: usize,
        budget_exceeded: bool,
    ) {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        state.reachability_checks += 1;
        state.reachability_budget_exceeded += u64::from(budget_exceeded);
        state.last_reachability_files = files as u64;
        state.last_reachability_bytes = bytes as u64;
        state.last_reachability_edges = edges as u64;
        state.last_reachability_parses = parses as u64;
        state.last_reachability_packages = packages as u64;
    }

    #[cfg(feature = "native")]
    pub(crate) fn record_refresh_scope(
        &mut self,
        total: usize,
        considered: usize,
        affected: usize,
    ) {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        state.refresh_considered_routes += considered as u64;
        state.refresh_affected_routes += affected as u64;
        state.last_refresh_considered_routes = considered as u64;
        state.last_refresh_affected_routes = affected as u64;
        state.last_refresh_total_routes = total as u64;
    }

    pub fn metrics(&self) -> PackageRouteMetrics {
        let state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        PackageRouteMetrics {
            cache_hits: state.cache_hits,
            cache_misses: state.cache_misses,
            manifest_reads: state.search.manifest_reads(),
            refresh_considered_routes: state.refresh_considered_routes,
            refresh_affected_routes: state.refresh_affected_routes,
            last_refresh_considered_routes: state.last_refresh_considered_routes,
            last_refresh_affected_routes: state.last_refresh_affected_routes,
            last_refresh_total_routes: state.last_refresh_total_routes,
            resolution_cache_entries: state.resolutions.len() as u64,
            manifest_cache_entries: state.search.len() as u64,
            resolution_cache_evictions: state.resolution_evictions,
            manifest_cache_evictions: state.search.evictions(),
            reachability_checks: state.reachability_checks,
            reachability_budget_exceeded: state.reachability_budget_exceeded,
            last_reachability_files: state.last_reachability_files,
            last_reachability_bytes: state.last_reachability_bytes,
            last_reachability_edges: state.last_reachability_edges,
            last_reachability_parses: state.last_reachability_parses,
            last_reachability_packages: state.last_reachability_packages,
        }
    }

    #[cfg(test)]
    fn debug_validation_cache_counts(&self) -> (usize, usize, usize) {
        let state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        (
            state.canonical_paths.len(),
            state.stamp_snapshots.len(),
            state.stamp_snapshots.captures(),
        )
    }
}

fn resolution_context_from_search(
    importer: &Path,
    occurrence_mode: super::PackageResolutionMode,
    module_resolution: Option<&str>,
    module: Option<&str>,
    active_conditions: impl IntoIterator<Item = impl Into<String>>,
    search: &mut super::search::PackageSearchCache,
) -> (PackageResolutionContext, Vec<PathBuf>) {
    let mut inputs = Vec::new();
    let start = importer.parent().unwrap_or(importer);
    let nearest_scope = super::search::nearest_package_manifest(start, &mut inputs, search);
    let package_is_module = nearest_scope.as_ref().map(|(_, manifest)| {
        manifest.get("type").and_then(serde_json::Value::as_str) == Some("module")
    });
    let mut context = PackageResolutionContext::for_importer(
        importer,
        occurrence_mode,
        module_resolution,
        module,
        active_conditions,
        package_is_module,
    );
    context.scope_manifest_path = nearest_scope.map(|(root, _)| root.join("package.json"));
    (context, inputs)
}

#[cfg(test)]
mod tests;
