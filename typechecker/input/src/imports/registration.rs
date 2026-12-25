use std::path::{Path, PathBuf};

use vize_shared_lib::{FxHashMap, FxHashSet};

use super::super::imports_aliases::PathAliasResolver;
use super::super::path_cache::CanonicalPathCache;
use super::session::{EdgeScope, LocalImportSession};
use super::{
    ImportFileOptions, extract_module_specifier_occurrences, is_declaration_file,
    is_relative_specifier, resolve_import_base, resolve_import_base_with_inputs,
};

mod reachability;
mod scan;

use scan::source_needs_virtual_registration;

#[derive(Clone, Default)]
pub(super) struct VirtualRegistrationDiscovery {
    pub(super) package_routes: Vec<vize_typechecker_config::PackageRouteBinding>,
    pub(super) package_sources: Vec<PathBuf>,
}

#[derive(Clone)]
pub(super) struct CachedVirtualRegistration {
    needs_registration: bool,
    discovery: VirtualRegistrationDiscovery,
    package_routes_reported: bool,
}

/// Reachability of one package route never depends on the importer that
/// reached it: the bounded scan resolves nested specifiers from the package's
/// own files. Keying on the manifest, spelling, and resolution context keeps
/// the scan to once per distinct route instead of once per occurrence.
type PackageReachabilityKey = (
    PathBuf,
    vize_shared_lib::String,
    vize_typechecker_config::PackageResolutionContext,
    u8,
);

type ParsedSpecifiers = Option<Box<[super::specifiers::ModuleSpecifierOccurrence]>>;

#[derive(Default)]
pub(super) struct VirtualRegistrationCache {
    registrations: FxHashMap<(PathBuf, bool), CachedVirtualRegistration>,
    reachability: FxHashMap<
        PackageReachabilityKey,
        vize_typechecker_resolver::reachability::PackageRouteReachability,
    >,
    /// Package files every reachability scan of this check reads and parses.
    /// Their edges depend on the [`EdgeScope`]; finished scans are reused
    /// across alias configurations whose answers agree.
    reachability_sources:
        FxHashMap<EdgeScope, vize_typechecker_resolver::reachability::ReachabilitySources>,
    negative_alias_sources: FxHashSet<PathBuf>,
    /// Specifiers read by registration frontiers in this program. Overlapping
    /// candidates share the immutable parse result.
    pub(super) module_specifiers: FxHashMap<PathBuf, ParsedSpecifiers>,
    /// Specifiers earlier programs read. A program still prepares each file
    /// it reaches once, so its frontiers look ahead as before.
    parsed: FxHashMap<PathBuf, ParsedSpecifiers>,
    #[cfg(test)]
    source_reads: usize,
}

impl VirtualRegistrationCache {
    /// Drop what depends on the previous program's aliases.
    pub fn begin_program(&mut self) {
        self.registrations.clear();
        self.reachability.clear();
        self.negative_alias_sources.clear();
        self.parsed.extend(self.module_specifiers.drain());
    }

    /// Adopt the specifiers an earlier program read for `pending`, returning
    /// the paths still unread.
    pub(super) fn adopt_parsed(&mut self, pending: Vec<PathBuf>) -> Vec<PathBuf> {
        if self.parsed.is_empty() {
            return pending;
        }
        pending
            .into_iter()
            .filter(|path| match self.parsed.remove(path) {
                Some(parsed) => {
                    self.module_specifiers.insert(path.clone(), parsed);
                    false
                }
                None => true,
            })
            .collect()
    }

    pub(super) fn reachability_sources(
        &mut self,
        scope: EdgeScope,
    ) -> &mut vize_typechecker_resolver::reachability::ReachabilitySources {
        // `vize check` runs once: nothing refreshes from these inputs.
        self.reachability_sources
            .entry(scope)
            .or_insert_with(vize_typechecker_resolver::reachability::ReachabilitySources::untracked)
    }

    #[cfg(test)]
    pub(super) fn finished_scans(&self) -> usize {
        self.reachability_sources
            .values()
            .map(vize_typechecker_resolver::reachability::ReachabilitySources::finished_scans)
            .sum()
    }

    #[cfg(test)]
    pub(super) fn registration_entries(&self) -> usize {
        self.registrations.len()
    }

    #[cfg(test)]
    pub(super) fn source_reads(&self) -> usize {
        self.source_reads
    }
}

/// One walk of the sources reachable from a single registration candidate.
#[derive(Default)]
struct RegistrationFrontier {
    visited: FxHashSet<PathBuf>,
    queue: Vec<PathBuf>,
    #[cfg(test)]
    source_reads: usize,
}

/// A file inside a package that imports that package's own name pulls the
/// package entry, not an internal alias such as `#/composables/file`. Only the
/// package's own scope self-references: a nested consumer (nuxt/ui's `docs/`,
/// with its own `package.json`) reaches the library through `node_modules`.
pub(super) fn importer_is_inside_own_package_entry(
    importer: &Path,
    route: &vize_typechecker_config::PackageRoute,
    specifier: &str,
) -> bool {
    let Some(name) = route.package_name.as_deref() else {
        return false;
    };
    let own_entry = specifier == name
        || specifier
            .strip_prefix(name)
            .is_some_and(|rest| rest.starts_with('/'));
    own_entry
        && vize_typechecker_config::is_package_self_reference_scope(importer, &route.package_root)
}

pub(super) fn non_relative_import_needs_virtual_registration(
    path: &Path,
    canonical_paths: &mut CanonicalPathCache,
    options: ImportFileOptions,
    aliases: Option<&PathAliasResolver>,
    packages: Option<&mut vize_typechecker_config::PackageRouteResolver>,
    session: &mut LocalImportSession,
    discovery: &mut VirtualRegistrationDiscovery,
) -> bool {
    let pure_alias = packages.is_none();
    if pure_alias
        && session
            .registration_cache
            .negative_alias_sources
            .contains(path)
    {
        return false;
    }
    let cache_key = (path.to_path_buf(), packages.is_some());
    if let Some(cached) = session.registration_cache.registrations.get_mut(&cache_key) {
        // Route bindings are collection-global facts; sources are caller-local
        // invalidation inputs for the outer route that reached this memo.
        if !cached.package_routes_reported {
            discovery
                .package_routes
                .extend(cached.discovery.package_routes.iter().cloned());
            cached.package_routes_reported = true;
        }
        discovery
            .package_sources
            .extend(cached.discovery.package_sources.iter().cloned());
        return cached.needs_registration;
    }

    let mut frontier = RegistrationFrontier {
        queue: vec![path.to_path_buf()],
        ..Default::default()
    };
    let mut discovered = Vec::new();
    let needs_registration = source_needs_virtual_registration(
        &mut frontier,
        canonical_paths,
        options,
        aliases,
        packages,
        session,
        &mut discovered,
    );
    #[cfg(test)]
    {
        session.registration_cache.source_reads += frontier.source_reads;
    }
    // A completely scanned Vue-free closure proves every member negative.
    // Package walks retain their full caller-specific invalidation inputs.
    if pure_alias && !needs_registration {
        session
            .registration_cache
            .negative_alias_sources
            .extend(frontier.visited.iter().cloned());
    }
    // Only a package route reads the sources its walk visited (as the
    // route's dependency paths); a pure alias walk stops at its first Vue
    // hit and reports none.
    let resolved_discovery = VirtualRegistrationDiscovery {
        package_routes: discovered,
        package_sources: if needs_registration && !pure_alias {
            frontier.visited.into_iter().collect()
        } else {
            Vec::new()
        },
    };
    discovery
        .package_routes
        .extend(resolved_discovery.package_routes.iter().cloned());
    discovery
        .package_sources
        .extend(resolved_discovery.package_sources.iter().cloned());
    session.registration_cache.registrations.insert(
        cache_key,
        CachedVirtualRegistration {
            needs_registration,
            discovery: resolved_discovery,
            package_routes_reported: true,
        },
    );
    needs_registration
}
