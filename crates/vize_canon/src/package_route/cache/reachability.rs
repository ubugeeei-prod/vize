//! Stamp-validated reachability scans shared across editor preparations.
//!
//! An editor edit rebuilds its alias context, and every rebuild used to scan
//! each package route's source graph again. The scan only depends on the files
//! it consulted, so a result stays reusable while those inputs keep their
//! stamps, exactly like a cached route lookup.

use std::path::PathBuf;

use vize_carton::String;

use super::super::stamp::{
    InputStamp, stamp_paths, stamp_paths_with_cache, stamps_are_current,
    stamps_are_current_with_cache,
};
use super::super::{PackageResolutionContext, PackageRoute};
use super::PackageRouteResolver;
use crate::batch::virtual_project::PackageRouteReachability;

/// `(resolution scope, manifest, specifier, context, budget)`. The scope
/// identifies the aliases and compiler options the scan resolved with. The
/// importer is not part of it: a scan reads only its route, which the entry
/// keeps and compares, so every importer reaching an equal route shares it.
pub(crate) type ReachabilityCacheKey = (u64, PathBuf, String, PackageResolutionContext, u8);

const REACHABILITY_CACHE_CAPACITY: usize = 512;

pub(super) struct CachedReachability {
    route: PackageRoute,
    reachability: PackageRouteReachability,
    stamps: Vec<InputStamp>,
    last_used: u64,
    last_validated_epoch: u64,
}

impl PackageRouteResolver {
    /// A previous scan whose consulted inputs are unchanged.
    pub(crate) fn cached_reachability(
        &self,
        key: &ReachabilityCacheKey,
        route: &PackageRoute,
    ) -> Option<PackageRouteReachability> {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let epoch = state.validation_epoch;
        let (validated, stamps) = state
            .reachability
            .get(key)
            .filter(|cached| cached.route == *route)
            .map(|cached| (cached.last_validated_epoch, cached.stamps.clone()))?;
        let current = (epoch != 0 && validated == epoch)
            || if epoch == 0 {
                stamps_are_current(&stamps)
            } else {
                stamps_are_current_with_cache(&stamps, &mut state.stamp_snapshots)
            };
        if !current {
            state.reachability.remove(key);
            return None;
        }
        state.clock = state.clock.wrapping_add(1);
        let clock = state.clock;
        let cached = state.reachability.get_mut(key)?;
        cached.last_used = clock;
        cached.last_validated_epoch = epoch;
        Some(cached.reachability.clone())
    }

    pub(crate) fn store_reachability(
        &self,
        key: ReachabilityCacheKey,
        route: &PackageRoute,
        reachability: &PackageRouteReachability,
    ) {
        let mut state = self
            .state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let stamps = if state.validation_epoch == 0 {
            stamp_paths(&reachability.inputs)
        } else {
            stamp_paths_with_cache(&reachability.inputs, &mut state.stamp_snapshots, None)
        };
        if state.reachability.len() >= REACHABILITY_CACHE_CAPACITY
            && !state.reachability.contains_key(&key)
        {
            // The next preparation of the same project reaches the same routes
            // again. Evicting scans the current one already used would make a
            // working set larger than the capacity miss on every edit, so only
            // scans no current preparation used are evicted, and the cache
            // holds at most the larger of the capacity and one working set.
            let epoch = state.validation_epoch;
            let oldest = state
                .reachability
                .iter()
                .filter(|(_, cached)| epoch == 0 || cached.last_validated_epoch != epoch)
                .min_by_key(|(_, cached)| cached.last_used)
                .map(|(key, _)| key.clone());
            if let Some(oldest) = oldest {
                state.reachability.remove(&oldest);
            }
        }
        state.clock = state.clock.wrapping_add(1);
        let entry = CachedReachability {
            route: route.clone(),
            reachability: reachability.clone(),
            stamps,
            last_used: state.clock,
            last_validated_epoch: state.validation_epoch,
        };
        state.reachability.insert(key, entry);
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::{REACHABILITY_CACHE_CAPACITY, ReachabilityCacheKey};
    use crate::PackageRouteResolver;
    use crate::batch::virtual_project::PackageRouteReachability;

    fn route(index: usize) -> crate::PackageRoute {
        let root =
            PathBuf::from(vize_carton::cstr!("/workspace/node_modules/package-{index}").as_str());
        crate::PackageRoute {
            source_paths: Vec::new(),
            dependency_paths: Vec::new(),
            source_targets: Vec::new(),
            manifest_path: root.join("package.json"),
            package_link_root: root.clone(),
            package_root: root,
            package_name: Some(vize_carton::cstr!("package-{index}")),
            workspace_source: false,
            nested_routes: Vec::new(),
        }
    }

    fn key(route: &crate::PackageRoute) -> ReachabilityCacheKey {
        (
            0,
            route.manifest_path.clone(),
            route.package_name.clone().unwrap_or_default(),
            crate::PackageResolutionContext::default(),
            0,
        )
    }

    fn store(resolver: &PackageRouteResolver, routes: &[crate::PackageRoute]) {
        for route in routes {
            resolver.store_reachability(key(route), route, &PackageRouteReachability::default());
        }
    }

    fn hits(resolver: &PackageRouteResolver, routes: &[crate::PackageRoute]) -> usize {
        routes
            .iter()
            .filter(|route| resolver.cached_reachability(&key(route), route).is_some())
            .count()
    }

    #[test]
    fn a_preparation_larger_than_the_capacity_keeps_its_scans_for_the_next_one() {
        let resolver = PackageRouteResolver::default();
        let working_set = (0..REACHABILITY_CACHE_CAPACITY + 64)
            .map(route)
            .collect::<Vec<_>>();
        {
            let _preparation = resolver.validation_scope();
            store(&resolver, &working_set);
        }
        let _next = resolver.validation_scope();
        assert_eq!(hits(&resolver, &working_set), working_set.len());
    }

    #[test]
    fn scans_no_current_preparation_used_are_still_evicted() {
        let resolver = PackageRouteResolver::default();
        let old = (0..REACHABILITY_CACHE_CAPACITY)
            .map(route)
            .collect::<Vec<_>>();
        {
            let _preparation = resolver.validation_scope();
            store(&resolver, &old);
        }
        let fresh = (REACHABILITY_CACHE_CAPACITY..REACHABILITY_CACHE_CAPACITY + 16)
            .map(route)
            .collect::<Vec<_>>();
        let _next = resolver.validation_scope();
        store(&resolver, &fresh);
        assert_eq!(hits(&resolver, &fresh), fresh.len());
        assert_eq!(hits(&resolver, &old), old.len() - fresh.len());
    }

    #[test]
    fn unscoped_callers_keep_the_plain_bound() {
        let resolver = PackageRouteResolver::default();
        let routes = (0..REACHABILITY_CACHE_CAPACITY + 8)
            .map(route)
            .collect::<Vec<_>>();
        store(&resolver, &routes);
        assert_eq!(hits(&resolver, &routes), REACHABILITY_CACHE_CAPACITY);
    }
}
