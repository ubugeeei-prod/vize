//! Temporary numeric-only observation; no package decisions are changed.

use crate::{PackageResolutionContext, PackageResolutionMode, PackageRoute, PackageRouteResolver};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use vize_carton::{FxHashSet, String};

pub(super) enum Work {
    Context,
    Lookup,
    Inputs,
    Reachability,
    Session,
    Scan,
    Store,
    Finish,
}

pub(super) struct Observation {
    started: Option<Instant>,
    resolver: PackageRouteResolver,
    initial: crate::PackageRouteMetrics,
    calls: usize,
    runtime_skips: usize,
    keys: FxHashSet<(
        PathBuf,
        String,
        PackageResolutionMode,
        PackageResolutionContext,
    )>,
    route_keys: FxHashSet<(PathBuf, String, PackageResolutionContext)>,
    importers: FxHashSet<PathBuf>,
    local_hits: usize,
    session_hits: usize,
    session_misses: usize,
    scans: usize,
    finished: usize,
    work: [usize; 5],
    durations: [Duration; 8],
}
impl Observation {
    pub(super) fn new(resolver: &PackageRouteResolver) -> Self {
        Self {
            started: crate::corsa_bridge::preparation_trace::enabled().then(Instant::now),
            resolver: resolver.clone(),
            initial: resolver.metrics(),
            calls: 0,
            runtime_skips: 0,
            keys: FxHashSet::default(),
            route_keys: FxHashSet::default(),
            importers: FxHashSet::default(),
            local_hits: 0,
            session_hits: 0,
            session_misses: 0,
            scans: 0,
            finished: 0,
            work: [0; 5],
            durations: [Duration::ZERO; 8],
        }
    }
    pub(super) fn start(&self) -> Option<Instant> {
        self.started.map(|_| Instant::now())
    }
    pub(super) fn record(&mut self, work: Work, started: Option<Instant>) {
        if let Some(started) = started {
            self.durations[work as usize] += started.elapsed();
        }
    }
    pub(super) fn call(&mut self, runtime: bool) {
        if self.started.is_some() {
            self.calls += 1;
            self.runtime_skips += usize::from(runtime);
        }
    }
    pub(super) fn key(
        &mut self,
        importer: &Path,
        specifier: &str,
        mode: PackageResolutionMode,
        context: &PackageResolutionContext,
        route: Option<&PackageRoute>,
    ) {
        if self.started.is_none() {
            return;
        }
        self.importers.insert(importer.to_path_buf());
        self.keys.insert((
            importer.to_path_buf(),
            specifier.into(),
            mode,
            context.clone(),
        ));
        if let Some(route) = route {
            self.route_keys.insert((
                route.manifest_path.clone(),
                specifier.into(),
                context.clone(),
            ));
        }
    }
    pub(super) fn local(&mut self, hit: bool) {
        if self.started.is_some() {
            self.local_hits += usize::from(hit);
        }
    }
    pub(super) fn session(&mut self, hit: bool) {
        if self.started.is_some() {
            self.session_hits += usize::from(hit);
            self.session_misses += usize::from(!hit);
        }
    }
    pub(super) fn scanned(
        &mut self,
        scan: &crate::batch::virtual_project::PackageRouteReachability,
        finished: usize,
    ) {
        if self.started.is_none() {
            return;
        }
        self.scans += 1;
        self.finished += finished;
        self.work[0] += scan.work.files;
        self.work[1] += scan.work.bytes;
        self.work[2] += scan.work.edges;
        self.work[3] += scan.work.parses;
        self.work[4] += scan.work.packages;
    }
}
impl Drop for Observation {
    fn drop(&mut self) {
        let Some(started) = self.started else {
            return;
        };
        let current = self.resolver.metrics();
        let ms = |i: usize| self.durations[i].as_secs_f64() * 1000.0;
        tracing::info!(target: "vize_editor_package_routes", event = "aggregate",
            elapsed_ms = started.elapsed().as_secs_f64() * 1000.0,
            calls = self.calls, runtime_skips = self.runtime_skips,
            unique_keys = self.keys.len(), unique_importers = self.importers.len(),
            unique_manifest_specifier_contexts = self.route_keys.len(), local_hits = self.local_hits,
            session_hits = self.session_hits, session_misses = self.session_misses,
            scans = self.scans, finished_scans = self.finished,
            context_ms = ms(0), lookup_ms = ms(1), inputs_ms = ms(2), reachability_ms = ms(3),
            session_ms = ms(4), scan_ms = ms(5), store_ms = ms(6), finish_ms = ms(7),
            logical_files = self.work[0], logical_bytes = self.work[1], logical_edges = self.work[2],
            logical_parses = self.work[3], logical_packages = self.work[4],
            resolver_hits = current.cache_hits.saturating_sub(self.initial.cache_hits),
            resolver_misses = current.cache_misses.saturating_sub(self.initial.cache_misses),
            manifest_reads = current.manifest_reads.saturating_sub(self.initial.manifest_reads),
            resolution_evictions = current.resolution_cache_evictions.saturating_sub(self.initial.resolution_cache_evictions),
            manifest_evictions = current.manifest_cache_evictions.saturating_sub(self.initial.manifest_cache_evictions));
    }
}
