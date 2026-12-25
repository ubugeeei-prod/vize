use rayon::prelude::*;

use super::reachability::scan_route_reachability;

use super::super::session::{AliasScope, LocalImportSession};
use super::{
    CanonicalPathCache, ImportFileOptions, Path, PathAliasResolver, RegistrationFrontier,
    extract_module_specifier_occurrences, is_declaration_file, is_relative_specifier,
    resolve_import_base,
};

pub(super) fn source_needs_virtual_registration(
    frontier: &mut RegistrationFrontier,
    canonical_paths: &mut CanonicalPathCache,
    options: ImportFileOptions,
    aliases: Option<&PathAliasResolver>,
    mut packages: Option<&mut vize_typechecker_config::PackageRouteResolver>,
    session: &mut LocalImportSession,
    discovered_routes: &mut Vec<vize_typechecker_config::PackageRouteBinding>,
) -> bool {
    let mut needs_registration = false;
    let alias_scope = AliasScope::new(aliases, options);
    while let Some(file) = frontier.queue.pop() {
        // A pure alias walk answers only whether its closure reaches Vue: it
        // finds no package routes, and only a negative answer keeps what it
        // visited (`negative_alias_sources`). The first hit settles it.
        if needs_registration && packages.is_none() {
            break;
        }
        if !frontier.visited.insert(file.clone()) {
            continue;
        }
        if packages.is_none()
            && session
                .registration_cache
                .negative_alias_sources
                .contains(&file)
        {
            continue;
        }
        if file.extension().and_then(|extension| extension.to_str()) == Some("vue") {
            needs_registration = true;
            continue;
        }

        #[cfg(test)]
        {
            frontier.source_reads += 1;
        }
        if !session
            .registration_cache
            .module_specifiers
            .contains_key(&file)
        {
            // Candidate closures overlap heavily. Read and scan the unresolved
            // portion of this frontier together, outside the serial resolver.
            let pending = std::iter::once(&file)
                .chain(frontier.queue.iter())
                .filter(|path| !frontier.visited.contains(*path) || **path == file)
                .filter(|path| {
                    path.extension().is_none_or(|extension| extension != "vue")
                        && !session
                            .registration_cache
                            .module_specifiers
                            .contains_key(*path)
                })
                .cloned()
                .collect::<Vec<_>>();
            let unread = session.registration_cache.adopt_parsed(pending.clone());
            if !unread.is_empty() {
                let loaded = unread
                    .into_par_iter()
                    .map(|path| {
                        let occurrences = std::fs::read_to_string(&path).ok().map(|source| {
                            extract_module_specifier_occurrences(&source).into_boxed_slice()
                        });
                        (path, occurrences)
                    })
                    .collect::<Vec<_>>();
                session.registration_cache.module_specifiers.extend(loaded);
            }
            // Their package imports resolve off this thread, like a frontier's.
            super::super::parallel::prepare_pending(
                &pending,
                session,
                packages.as_deref(),
                aliases,
                options,
            );
        }
        let Some(cached) = session.registration_cache.module_specifiers.remove(&file) else {
            continue;
        };
        let Some(occurrences) = cached else {
            session
                .registration_cache
                .module_specifiers
                .insert(file, None);
            continue;
        };
        let Some(dir) = file.parent() else {
            session
                .registration_cache
                .module_specifiers
                .insert(file, Some(occurrences));
            continue;
        };

        for occurrence in occurrences.iter() {
            let specifier = occurrence.specifier.clone();
            let candidate = Path::new(specifier.as_str());
            let resolved = if is_relative_specifier(&specifier) {
                session.local_resolutions.resolve(
                    &vize_shared_lib::typescript_ownership::join_specifier(dir, specifier.as_str()),
                    canonical_paths,
                    options,
                )
            } else if candidate.is_absolute() {
                session
                    .local_resolutions
                    .resolve(candidate, canonical_paths, options)
            } else {
                // The frontier resolved most of these already; a miss resolves
                // once and stays for the walk and the other closures.
                let aliased = aliases.and_then(|aliases| {
                    session
                        .alias_targets_mut(alias_scope)
                        .entry(specifier.clone())
                        .or_insert_with(|| {
                            aliases.resolve(
                                &specifier,
                                canonical_paths,
                                options,
                                resolve_import_base,
                            )
                        })
                        .clone()
                });
                if aliased.is_some() {
                    aliased
                } else if vize_typechecker_resolver::reachability::is_vue_runtime_support_specifier(
                    &specifier,
                ) {
                    None
                } else if let Some(packages) = packages.as_deref_mut() {
                    // The frontier that read this file usually resolved these
                    // already; a miss takes the serial path like before.
                    let context_key = (
                        alias_scope.resolution(),
                        dir.to_path_buf(),
                        file.extension().map(std::ffi::OsString::from),
                        occurrence.mode,
                    );
                    let (context, context_inputs) =
                        match session.resolution_contexts.get(&context_key) {
                            Some(cached) => cached.clone(),
                            None => {
                                let computed = match aliases {
                                    Some(aliases) => aliases.package_resolution_context(
                                        packages,
                                        &file,
                                        occurrence.mode,
                                    ),
                                    None => packages.resolution_context(
                                        &file,
                                        occurrence.mode,
                                        None,
                                        None,
                                        std::iter::empty::<vize_shared_lib::String>(),
                                    ),
                                };
                                session
                                    .resolution_contexts
                                    .insert(context_key, computed.clone());
                                computed
                            }
                        };
                    let source_options =
                        vize_typechecker_config::PackageSourceOptions::new(options.include_js);
                    let lookup_key = (
                        dir.to_path_buf(),
                        specifier.clone(),
                        source_options,
                        context.clone(),
                    );
                    let lookup = match session.package_lookups.get(&lookup_key) {
                        Some(cached) => cached.clone(),
                        None => {
                            let lookup: super::super::cache::CachedPackageLookup = packages
                                .lookup_with_context(
                                    dir,
                                    &specifier,
                                    source_options,
                                    context.clone(),
                                )
                                .into();
                            session.package_lookups.insert(lookup_key, lookup.clone());
                            lookup
                        }
                    };
                    let watchable_negative = lookup.is_watchable_negative();
                    let (route, mut invalidation_paths) = lookup.into_parts();
                    invalidation_paths.extend(context_inputs);
                    invalidation_paths.push(file.clone());
                    let mut binding_route = None;
                    let mut track_reachability = false;
                    let mut needs_shadow = false;
                    let mut reachability_inputs = None;
                    if let Some(route) = route {
                        let reachability_key = (
                            route.manifest_path.clone(),
                            specifier.clone(),
                            context.clone(),
                            vize_typechecker_resolver::reachability::PACKAGE_REACHABILITY_BUDGET_REVISION,
                        );
                        let reachability = match session
                            .registration_cache
                            .reachability
                            .get(&reachability_key)
                        {
                            Some(cached) => cached.clone(),
                            None => {
                                let sources = session
                                    .registration_cache
                                    .reachability_sources(alias_scope.edges());
                                sources.set_alias_scope(alias_scope.token());
                                // These scoped CLI sources discard path histories, but retain
                                // bare alias answers for cross-program agreement.
                                let scanned = scan_route_reachability::<false>(
                                    &route,
                                    sources,
                                    canonical_paths,
                                    options,
                                    aliases,
                                    packages,
                                );
                                scanned.record_work(packages);
                                session
                                    .registration_cache
                                    .reachability
                                    .insert(reachability_key, scanned.clone());
                                scanned
                            }
                        };
                        track_reachability = reachability.requires_tracking();
                        needs_shadow = reachability.requires_shadow()
                            || route.requires_workspace_source_shadow();
                        needs_registration |= needs_shadow;
                        if !reachability.inputs.is_empty() {
                            reachability_inputs = Some(reachability.inputs);
                        }
                        if needs_shadow {
                            binding_route = Some(route.as_ref().clone());
                        }
                    }
                    if needs_shadow || track_reachability || watchable_negative {
                        super::super::super::imports_package_routes::dedup_paths_sorted(
                            &mut invalidation_paths,
                        );
                        // Every importer of the route shares its reachability set.
                        discovered_routes.push(vize_typechecker_config::PackageRouteBinding {
                            importer_path: file.clone(),
                            specifier: specifier.clone(),
                            occurrence_mode: occurrence.mode,
                            context: context.clone(),
                            route: binding_route,
                            invalidation_paths,
                            shared_invalidation_paths: reachability_inputs.into_iter().collect(),
                        });
                    }
                    None
                } else {
                    None
                }
            };
            let Some(resolved) = resolved else {
                continue;
            };
            if is_declaration_file(&resolved) && packages.is_none() {
                continue;
            }
            if resolved
                .extension()
                .and_then(|extension| extension.to_str())
                == Some("vue")
            {
                needs_registration = true;
                continue;
            }
            if !frontier.visited.contains(&resolved) {
                frontier.queue.push(resolved);
            }
        }
        session
            .registration_cache
            .module_specifiers
            .insert(file, Some(occurrences));
    }

    needs_registration
}
