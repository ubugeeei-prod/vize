//! Fail-closed construction of one editor alias/package-route snapshot.

use std::path::{Path, PathBuf};

use vize_carton::{FxHashMap, FxHashSet};

use super::AliasContext;
use super::routes::{RouteDiscovery, package_specifiers_from_frontier};
use crate::batch::ModuleSpecifierFactsCache;
use crate::batch::virtual_project::VirtualProject;
use crate::batch::virtual_project::dependency_scan::resolve_generated_dependency;
use crate::corsa_bridge::types::CorsaBridgeError;

pub(super) struct SourceRevision<'a> {
    pub requested_sources: &'a [(PathBuf, &'a str)],
    pub overlay_identity: u64,
}

#[cfg(test)]
pub(super) fn build(
    source_path: &Path,
    content: &str,
    overlays: &FxHashMap<PathBuf, &str>,
    revision: SourceRevision<'_>,
    resolver: &mut crate::PackageRouteResolver,
    options: crate::corsa_bridge::vue_document::CorsaVueVirtualDocumentOptions,
    environment: crate::corsa_bridge::vue_document::CorsaProjectEnvironment<'_>,
) -> Result<AliasContext, CorsaBridgeError> {
    // Syntax facts belong to this preparation only: later edits, overlays and
    // configuration changes always start with a new owner.
    build_with_import_facts(
        source_path,
        content,
        overlays,
        revision,
        resolver,
        options,
        environment,
        &mut ModuleSpecifierFactsCache::default(),
    )
}

#[expect(
    clippy::too_many_arguments,
    reason = "explicit preparation inputs plus build-local syntax facts"
)]
pub(super) fn build_with_import_facts(
    source_path: &Path,
    content: &str,
    overlays: &FxHashMap<PathBuf, &str>,
    revision: SourceRevision<'_>,
    resolver: &mut crate::PackageRouteResolver,
    options: crate::corsa_bridge::vue_document::CorsaVueVirtualDocumentOptions,
    environment: crate::corsa_bridge::vue_document::CorsaProjectEnvironment<'_>,
    facts: &mut ModuleSpecifierFactsCache,
) -> Result<AliasContext, CorsaBridgeError> {
    // Use the same physical host for package routes and mirroring. Logical symlink
    // spellings can split a private imports manifest from its generated companions.
    let source_path = vize_carton::path::canonicalize_non_verbatim(source_path);
    let source_path = source_path.as_path();
    let discovered_config = source_path.ancestors().skip(1).find_map(|dir| {
        ["tsconfig.json", "jsconfig.json"]
            .into_iter()
            .map(|name| dir.join(name))
            .find(|path| path.is_file())
    });
    let root = environment
        .project_root
        .map(Path::to_path_buf)
        .or_else(|| {
            discovered_config
                .as_deref()
                .and_then(Path::parent)
                .map(Path::to_path_buf)
        })
        .unwrap_or_else(|| source_path.parent().unwrap_or(source_path).to_path_buf());
    let root = vize_carton::path::canonicalize_non_verbatim(&root);
    let configured_tsconfig = environment.tsconfig_path.map(|path| {
        if path.is_absolute() {
            path.to_path_buf()
        } else {
            root.join(path)
        }
    });

    let mut project = VirtualProject::new(&root).map_err(bridge_error)?;
    project.set_virtual_ts_options(environment.virtual_ts_options.clone());
    project.set_options_api(options.options_api);
    project.set_legacy_vue2(options.legacy_vue2);
    project.set_jsx_typecheck(options.jsx_typecheck);
    project.set_experimental_patterned_template(options.experimental_patterned_template);
    project.set_dialect(options.dialect);
    // The workspace root selects the mirror's filesystem scope, not the
    // compiler options for every package beneath it. Anchor the source to its
    // nearest config before resolving a solution-style project's references.
    if let Some(snapshot) = environment.editor_session.compiler_configuration() {
        #[expect(
            clippy::disallowed_types,
            reason = "native rebuilds retain the admitted owner's shared immutable compiler authority"
        )]
        let retained = std::sync::Arc::clone(snapshot);
        project
            .set_compiler_configuration_snapshot(retained)
            .map_err(bridge_error)?;
    } else {
        if let Some(tsconfig) = configured_tsconfig.or(discovered_config) {
            project.set_tsconfig_path(Some(tsconfig));
        }
        project.use_effective_tsconfig_for_source(source_path);
    }
    let namespace_identity = super::namespace::editor_namespace_identity(
        options,
        environment.virtual_ts_options,
        Some(&root),
        project.effective_tsconfig_path().as_deref(),
    );
    project.scope_editor_namespace(environment.editor_session.root()?, namespace_identity);
    project.set_session_script_registration(true);
    project.set_ambient_vue_template_ref(
        super::template_ref_ownership::editor_declares_vue_template_ref(
            environment.virtual_ts_options,
            overlays,
        ),
    );
    let imports_alias_template_ref = project.imports_alias_reexports_vue_template_ref();
    project.set_imports_alias_vue_template_ref(imports_alias_template_ref);
    let referenced_declarations = project.referenced_project_declarations(
        environment.virtual_ts_options,
        overlays,
        revision.requested_sources,
    );
    let virtual_ts_options = editor_declaration_options(
        &mut project,
        &revision,
        &referenced_declarations,
        environment,
    )?;
    project.set_editor_document_options(
        crate::batch::virtual_project::VueDocumentVirtualTsOptions {
            options_api: options.options_api,
            legacy_vue2: options.legacy_vue2,
            experimental_patterned_template: options.experimental_patterned_template,
            preserve_event_navigation: options.preserve_event_navigation,
            configured_global_template_ref: project.configured_global_template_ref(),
            imports_alias_template_ref,
            dialect: options.dialect,
            preserve_missing_vue_diagnostics: true,
        },
    );
    // The native editor queries this one importer. Reachable declarations must
    // be mirrored so user `paths` and relative declaration barrels resolve from
    // the session-private root, but they must stay inferred modules rather than
    // ambient program roots.
    project.set_declaration_roots(&[source_path.to_path_buf()]);
    project.set_package_route_resolver(resolver.clone());
    let package_resolution = project.package_resolution_settings();
    let aliases = project.dependency_alias_map();
    let mut package_routes = FxHashMap::default();
    let mut package_reachability = FxHashMap::default();
    let mut package_bindings = Vec::new();
    let mut route_inputs = FxHashSet::default();

    let register_phase = crate::corsa_bridge::preparation_trace::Phase::start(
        "alias_register_inputs",
        revision.requested_sources.len() + 1,
    );
    // An overlay edit invalidates generated contexts, not live membership.
    // Rebuild previously registered open sources in the same project revision
    // before stale contexts are pruned. Otherwise querying a dependency would
    // delete its still-open importer and recreate it on the next query.
    let refreshed_sources = environment
        .editor_session
        .cache()
        .overlay_sources_to_refresh(
            project.virtual_root(),
            revision.overlay_identity,
            source_path,
            overlays,
        );
    let mut inputs: Vec<(PathBuf, &str)> = vec![(source_path.to_path_buf(), content)];
    for path in &refreshed_sources {
        if let Some(source) = overlays.get(path) {
            inputs.push((path.clone(), source));
        }
    }
    for (path, source) in revision.requested_sources {
        let path = vize_carton::path::canonicalize_non_verbatim(path);
        if path == source_path {
            continue;
        }
        let source = overlays.get(&path).copied().unwrap_or(source);
        inputs.push((path, source));
    }
    for (path, source) in &referenced_declarations {
        inputs.push((path.clone(), source.as_str()));
    }
    // One revision shares its dependency type sources. A workspace-wide query
    // registers every Vue file, and a per-file snapshot would read, resolve
    // and parse the same imported type modules once per importer.
    project
        .register_paths_with_content(
            inputs
                .iter()
                .map(|(path, source)| (path.as_path(), *source)),
        )
        .map_err(bridge_error)?;
    register_phase.finish();
    let reachable_phase =
        crate::corsa_bridge::preparation_trace::Phase::start("alias_reachable_dependencies", 1);
    let unregistered = || {
        CorsaBridgeError::CommunicationError(vize_carton::cstr!(
            "Canon did not retain registered host {}",
            source_path.display()
        ))
    };
    let host_facts = project
        .editor_source_facts(source_path, facts)
        .ok_or_else(unregistered)?;
    let virtual_file = project
        .find_by_original(source_path)
        .ok_or_else(unregistered)?;
    let source_type = match virtual_file
        .virtual_path
        .extension()
        .and_then(|extension| extension.to_str())
    {
        Some("tsx") => oxc_span::SourceType::tsx(),
        Some("js" | "jsx") => oxc_span::SourceType::jsx(),
        _ => oxc_span::SourceType::ts(),
    };
    let host_specifiers = facts.collect_occurrences(&virtual_file.content, source_type);
    {
        let mut discovery = RouteDiscovery::new(
            &package_resolution,
            resolver,
            &mut package_routes,
            &mut package_reachability,
            &mut package_bindings,
            &mut route_inputs,
            &aliases,
        );
        let mut resolve_package =
            |importer: &Path, specifier: &str, mode: crate::PackageResolutionMode| {
                discovery.resolve(importer, specifier, mode)
            };
        let mut specifiers = host_specifiers
            .iter()
            .filter_map(|(specifier, mode)| {
                let importer_dir = source_path.parent().unwrap_or(source_path);
                if resolve_generated_dependency(specifier, importer_dir, &root, &aliases).is_some()
                {
                    return None;
                }
                resolve_package(source_path, specifier.as_str(), *mode).then(|| specifier.clone())
            })
            .collect::<Vec<_>>();
        specifiers.sort();
        specifiers.dedup();
        project
            .register_reachable_dependencies_with_import_facts(
                overlays,
                &specifiers,
                &mut resolve_package,
                facts,
            )
            .map_err(bridge_error)?;
    }

    reachable_phase.finish();
    let routes_phase =
        crate::corsa_bridge::preparation_trace::Phase::start("alias_package_routes", 1);
    let mut scanned_package_sources = FxHashSet::default();
    let mut registered_package_targets = FxHashSet::default();
    // Trace counts are inventories before each call, not rebuilt-work counters.
    loop {
        let binding_phase = crate::corsa_bridge::preparation_trace::Phase::start(
            "alias_routes_bindings",
            package_bindings.len(),
        );
        project.set_package_routes(package_bindings.clone());
        binding_phase.finish();
        let target_phase = crate::corsa_bridge::preparation_trace::Phase::start(
            "alias_routes_targets",
            registered_package_targets.len(),
        );
        project
            .register_package_route_targets_with_visited(&mut registered_package_targets)
            .map_err(bridge_error)?;
        target_phase.finish();
        let frontier_phase = crate::corsa_bridge::preparation_trace::Phase::start(
            "alias_routes_frontier",
            scanned_package_sources.len(),
        );
        let specifiers =
            package_specifiers_from_frontier(&project, &mut scanned_package_sources, facts);
        frontier_phase.finish();
        if specifiers.is_empty() {
            break;
        }
        {
            let walk_phase = crate::corsa_bridge::preparation_trace::Phase::start(
                "alias_routes_reachable",
                specifiers.len(),
            );
            let mut discovery = RouteDiscovery::new(
                &package_resolution,
                resolver,
                &mut package_routes,
                &mut package_reachability,
                &mut package_bindings,
                &mut route_inputs,
                &aliases,
            );
            let mut resolve_package =
                |importer: &Path, specifier: &str, mode: crate::PackageResolutionMode| {
                    discovery.resolve(importer, specifier, mode)
                };
            project
                .register_reachable_dependencies_with_import_facts(
                    overlays,
                    &specifiers,
                    &mut resolve_package,
                    facts,
                )
                .map_err(bridge_error)?;
            walk_phase.finish();
        }
        let sort_phase = crate::corsa_bridge::preparation_trace::Phase::start(
            "alias_routes_sort",
            package_bindings.len(),
        );
        package_bindings.sort_by(|left, right| {
            (&left.importer_path, &left.specifier).cmp(&(&right.importer_path, &right.specifier))
        });
        package_bindings.dedup_by(|left, right| left == right);
        sort_phase.finish();
    }
    let binding_phase = crate::corsa_bridge::preparation_trace::Phase::start(
        "alias_routes_final_bindings",
        package_bindings.len(),
    );
    project.set_package_routes(package_bindings);
    binding_phase.finish();
    let target_phase = crate::corsa_bridge::preparation_trace::Phase::start(
        "alias_routes_final_targets",
        registered_package_targets.len(),
    );
    project
        .register_package_route_targets_with_visited(&mut registered_package_targets)
        .map_err(bridge_error)?;
    target_phase.finish();
    project
        .finalize_package_routes_with_imports(|project| {
            project.finalize_editor_imports_with_import_facts(facts);
        })
        .map_err(bridge_error)?;
    routes_phase.finish();
    let mut route_inputs = route_inputs.into_iter().collect::<Vec<_>>();
    route_inputs.sort();
    // A host must retain one session-private identity as dependencies appear
    // and disappear. Switching back to the authored path would leave live
    // native overlays in the previous project after a rename or deletion.
    let configured_global_template_ref = project.configured_global_template_ref();
    let imports_alias_template_ref = project.template_ref_ownership().imports_alias;
    let mirror = Some(project);

    Ok(AliasContext {
        project_root: root,
        aliases,
        package_routes,
        route_inputs,
        refreshed_sources,
        host_facts,
        mirror,
        virtual_ts_options,
        configured_global_template_ref,
        imports_alias_template_ref,
        query_surface: Default::default(),
    })
}

/// Point references at the mirrored copies of the declarations registered in
/// this revision that need the mirror: referenced ones importing a `.vue`
/// module, and every declaration the explicit ambient session requests.
fn editor_declaration_options(
    project: &mut VirtualProject,
    revision: &SourceRevision<'_>,
    referenced: &[(PathBuf, vize_carton::String)],
    environment: crate::corsa_bridge::vue_document::CorsaProjectEnvironment<'_>,
) -> Result<crate::virtual_ts::VirtualTsOptions, CorsaBridgeError> {
    let mut options = environment.virtual_ts_options.clone();
    if options.reference_paths.is_empty() {
        return Ok(options);
    }
    let ambient = ambient_session(environment);
    let supplied = revision
        .requested_sources
        .iter()
        .filter(|(path, text)| {
            ambient
                || (options
                    .reference_paths
                    .iter()
                    .any(|reference| Path::new(reference.as_str()) == path)
                    && crate::batch::virtual_project::imports_vue_module(path, text))
        })
        .map(|(path, text)| (path.clone(), *text))
        .chain(
            referenced
                .iter()
                .map(|(path, text)| (path.clone(), text.as_str())),
        )
        .collect::<Vec<_>>();
    if supplied.is_empty() {
        return Ok(options);
    }
    project
        .project_declaration_references(&mut options, &supplied)
        .map_err(bridge_error)?;
    project.set_virtual_ts_options(options.clone());
    Ok(options)
}

#[cfg(feature = "ambient-project-declarations")]
fn ambient_session(
    environment: crate::corsa_bridge::vue_document::CorsaProjectEnvironment<'_>,
) -> bool {
    environment
        .editor_session
        .ambient_declarations
        .get()
        .is_some()
}

#[cfg(not(feature = "ambient-project-declarations"))]
fn ambient_session(_: crate::corsa_bridge::vue_document::CorsaProjectEnvironment<'_>) -> bool {
    false
}

fn bridge_error(error: crate::CorsaError) -> CorsaBridgeError {
    CorsaBridgeError::from(error)
}

#[cfg(test)]
mod jsconfig_tests;

#[cfg(test)]
mod package_targets_tests;

#[cfg(test)]
mod import_facts_tests;

#[cfg(test)]
mod stamp_import_facts_tests;
