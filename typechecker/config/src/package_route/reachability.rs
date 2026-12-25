//! Whether a package route leads to Vue, and what finding out cost.

#![expect(
    clippy::disallowed_types,
    reason = "one sorted input set is shared by every importer of a route"
)]

use std::path::PathBuf;
use std::sync::Arc;

use super::PackageRouteResolver;

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub enum ReachabilityOutcome {
    #[default]
    DoesNotReachVue,
    ReachesVue,
    BudgetExceeded,
}

#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct ReachabilityWork {
    pub files: usize,
    pub bytes: usize,
    pub edges: usize,
    pub parses: usize,
    pub packages: usize,
}

#[derive(Clone, Debug, Default)]
pub struct PackageRouteReachability {
    pub outcome: ReachabilityOutcome,
    /// Unique, byte-ordered (`as_os_str`) inputs. Shared, so every importer
    /// of the route reuses one sorted set instead of copying and re-sorting it.
    pub inputs: Arc<[PathBuf]>,
    pub work: ReachabilityWork,
}

impl PackageRouteReachability {
    pub fn requires_shadow(&self) -> bool {
        self.outcome == ReachabilityOutcome::ReachesVue
    }

    pub fn requires_tracking(&self) -> bool {
        self.outcome != ReachabilityOutcome::DoesNotReachVue
    }

    pub fn record_work(&self, resolver: &mut PackageRouteResolver) {
        resolver.record_reachability_work(
            self.work.files,
            self.work.bytes,
            self.work.edges,
            self.work.parses,
            self.work.packages,
            self.outcome == ReachabilityOutcome::BudgetExceeded,
        );
    }
}
