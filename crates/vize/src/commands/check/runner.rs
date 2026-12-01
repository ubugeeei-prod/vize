//! Check command execution logic.
//! The direct runner materializes one Corsa program per owning tsconfig so
//! project references retain their own compiler options.

use std::{
    path::Path,
    time::{Duration, Instant},
};

use super::{
    CheckArgs,
    imports::ImportFileOptions,
    imports_package_routes::sort_package_route_bindings,
    path_cache::CanonicalPathCache,
    patterns::CheckFileOptions,
    reporting::{JsonFileResult, JsonOutput, JsonProgramResult},
    tsconfig_inputs::{TsconfigInputCache, partition_program_owned_sources, tsconfig_allows_js},
};

mod collect;
mod default_imports;
mod diagnostics;
mod direct;
mod execution;
mod global_components;
mod ignores;
mod input_scope;
mod invocation;
mod nuxt_tsconfig;
mod output;
mod overlap;
mod program_inputs;
mod programs;
mod resolve;
mod shared_declarations;
#[cfg(unix)]
mod socket;
#[cfg(unix)]
mod socket_legacy;
#[cfg(test)]
mod tests;
mod text_style;

use crate::commands::check::imports::LocalImportSession;
use collect::collect_check_files_with_ignores;
use default_imports::{
    DefaultRunFileContext, ExplicitAmbientImportContext, LocalImportContext, canonical_file_set,
    collect_default_roots, register_ambient_declaration_files,
    register_explicit_ambient_imports_with_session, register_transitive_local_imports_with_session,
};
#[cfg(test)]
use diagnostics::is_suppressed_false_positive;
pub(crate) use direct::run_direct;
use execution::{
    CheckerSettings, ProgramExecution, ProgramExecutionInput, ProgramPlan, ProgramPreparation,
};
use global_components::{
    GlobalComponentStubOptions, build_virtual_ts_options, collect_project_global_component_stubs,
    collect_workspace_global_component_declarations_for_files, dialect_from_features,
    template_syntax_mode,
};
use input_scope::{exit_if_default_run_leaves_cwd, report_no_inputs};
#[cfg(test)]
use invocation::resolve_nuxt_project_root;
use invocation::{resolve_invocation_program, resolve_program_nuxt_project_root};
use nuxt_tsconfig::resolve_checker_tsconfig_path;
use output::{exit_after_execution_error, finish_executions};
use program_inputs::{ProgramInputContext, filter_for_program, project_graph_allows_js};
use programs::{CollectedRoots, ProgramCandidate, split_program_candidates};
use resolve::{
    display_path, explicit_input_root, external_input_tsconfig_boundary,
    resolve_declaration_emit_options, resolve_from_config_dir, resolve_project_root,
    resolve_project_root_with_boundary, resolve_tsconfig_path, resolve_tsconfig_path_with_boundary,
    validate_corsa_server_count, validate_inputs_in_root,
};
#[cfg(test)]
use resolve::{find_nearest_tsconfig_dir, resolve_declaration_dir};
#[cfg(unix)]
pub(crate) use socket::run_with_socket;
use text_style::TextStyle;

#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
fn collect_roots(
    args: &CheckArgs,
    invocation_project_root: &Path,
    cwd: &Path,
    invocation_tsconfig_path: Option<&Path>,
    jsx_typecheck: bool,
    cache: &mut TsconfigInputCache,
    canonical_paths: &mut CanonicalPathCache,
    check_ignore_set: Option<&ignores::CheckIgnoreSet>,
    package_routes: &mut vize_canon::PackageRouteResolver,
) -> CollectedRoots {
    let include_js =
        !args.patterns.is_empty() || project_graph_allows_js(invocation_tsconfig_path, cache);
    let import_options = ImportFileOptions {
        include_js,
        include_jsx: jsx_typecheck,
    };
    if args.patterns.is_empty() {
        let context = DefaultRunFileContext {
            project_root: invocation_project_root,
            cwd,
            tsconfig_path: invocation_tsconfig_path,
            import_options,
            check_ignore_set,
        };
        let collected = collect_default_roots(context, cache, canonical_paths, package_routes);
        exit_if_default_run_leaves_cwd(
            &collected.files,
            cwd,
            invocation_project_root,
            invocation_tsconfig_path,
            args.quiet,
        );
        return collected;
    }

    let files = collect_check_files_with_ignores(
        &args.patterns,
        CheckFileOptions {
            include_js,
            include_jsx: jsx_typecheck,
        },
        check_ignore_set,
    );
    let reported = canonical_file_set(&files, canonical_paths);
    CollectedRoots {
        files: files.clone(),
        inputs: files,
        reported,
        package_routes: Vec::new(),
    }
}

#[expect(clippy::too_many_arguments, reason = "independent emitter inputs")]
fn prepare_candidate(
    args: &CheckArgs,
    mut candidate: ProgramCandidate,
    cwd: &Path,
    invocation_project_root: &Path,
    explicit_input_root: &Path,
    validate_inputs: bool,
    tsconfig_boundary: Option<&Path>,
    jsx_typecheck: bool,
    settings: &CheckerSettings,
    cache: &mut TsconfigInputCache,
    canonical_paths: &mut CanonicalPathCache,
    package_route_resolver: &mut vize_canon::PackageRouteResolver,
    import_session: &mut LocalImportSession,
    (shared, referenced): (
        &mut shared_declarations::SharedDeclarations,
        &vize_l0::FxHashSet<std::path::PathBuf>,
    ),
) -> Result<ProgramPreparation, vize_l0::String> {
    let initial_root = candidate
        .tsconfig_path
        .as_deref()
        .and_then(Path::parent)
        .unwrap_or(invocation_project_root);
    let logical_program_root = if candidate.rebuild_supporting_files {
        Some(initial_root.to_path_buf())
    } else if args.patterns.is_empty() {
        Some(invocation_project_root.to_path_buf())
    } else {
        None
    };
    let import_options = ImportFileOptions {
        include_js: candidate
            .tsconfig_path
            .as_deref()
            .is_some_and(|path| tsconfig_allows_js(path, cache)),
        include_jsx: jsx_typecheck,
    };
    let mut import_time = Duration::ZERO;
    let mut authored_imports = Vec::new();
    let mut explicit_program_declarations = Vec::new();
    let mut package_routes = std::mem::take(&mut candidate.package_routes);
    import_session.begin_program(package_route_resolver);
    // Validate only the paths requested by the user. Their relative imports
    // may legitimately leave this root and still belong to the TS program.
    validate_inputs_in_root(explicit_input_root, &candidate.inputs, validate_inputs)?;
    if !args.patterns.is_empty() || candidate.rebuild_supporting_files {
        let import_start = Instant::now();
        let discovered = register_transitive_local_imports_with_session(
            &mut candidate.files,
            LocalImportContext {
                cwd,
                tsconfig_path: candidate.tsconfig_path.as_deref(),
                import_options,
            },
            canonical_paths,
            package_route_resolver,
            import_session,
        );
        import_time += import_start.elapsed();
        authored_imports = discovered.authored;
        package_routes.extend(discovered.package_routes);
    }
    if args.patterns.is_empty() && candidate.rebuild_supporting_files {
        register_ambient_declaration_files(
            &mut candidate.files,
            initial_root,
            candidate.tsconfig_path.as_deref(),
            cache,
        );
        let import_start = Instant::now();
        let discovered = register_transitive_local_imports_with_session(
            &mut candidate.files,
            LocalImportContext {
                cwd,
                tsconfig_path: candidate.tsconfig_path.as_deref(),
                import_options,
            },
            canonical_paths,
            package_route_resolver,
            import_session,
        );
        import_time += import_start.elapsed();
        package_routes.extend(discovered.package_routes);
    }
    let project_root = resolve_project_root_with_boundary(
        candidate.tsconfig_path.as_deref(),
        cwd,
        &candidate.files,
        tsconfig_boundary,
    );
    let discovered_tsconfig_path = candidate.tsconfig_path.clone().or_else(|| {
        resolve_tsconfig_path_with_boundary(
            None,
            cwd,
            &project_root,
            &candidate.files,
            tsconfig_boundary,
        )
    });
    // A nested selected owner may reject every explicit JavaScript input.
    // Validate its authored chain before the file filter can end the run.
    if let Some(path) = discovered_tsconfig_path.as_deref() {
        input_scope::validate_tsconfig_chain(path)?;
    }
    let program_tsconfig_path = filter_for_program(ProgramInputContext {
        tsconfig_path: discovered_tsconfig_path.as_deref(),
        explicit: !args.patterns.is_empty(),
        include_jsx: jsx_typecheck,
        files: &mut candidate.files,
        inputs: &mut candidate.inputs,
        reported: &mut candidate.reported,
        cache,
        canonical_paths,
    });
    if !args.patterns.is_empty() && candidate.inputs.is_empty() {
        return Ok(ProgramPreparation {
            execution: None,
            excluded_explicit_inputs: true,
        });
    }
    // A referenced project's source is reported by its own program (#11642),
    // and enters this one as the declaration that program emitted (#12102).
    let (authored_imports, foreign_sources) = partition_program_owned_sources(
        program_tsconfig_path.as_deref(),
        authored_imports,
        jsx_typecheck,
        cache,
    );
    candidate.reported.extend(
        authored_imports
            .into_iter()
            .map(|path| canonical_paths.canonicalize(&path)),
    );
    let mut foreign_declarations = Vec::new();
    let mut declared = vize_l0::FxHashSet::default();
    for source in foreign_sources {
        let canonical = canonical_paths.canonicalize(&source.path);
        if let Some(declaration) =
            shared.declaration_for(&source.owner, &canonical, canonical_paths)?
        {
            foreign_declarations.push((source.path, declaration.to_path_buf()));
            declared.insert(canonical);
        }
    }
    if !args.patterns.is_empty()
        && let Some(program_tsconfig_path) = program_tsconfig_path.as_deref()
    {
        let workspace_global_component_declarations =
            collect_workspace_global_component_declarations_for_files(
                &project_root,
                &candidate.files,
            );
        let import_start = Instant::now();
        let registered = register_explicit_ambient_imports_with_session(
            &mut candidate.files,
            ExplicitAmbientImportContext::new(
                &project_root,
                cwd,
                program_tsconfig_path,
                explicit_input_root,
                &workspace_global_component_declarations,
                import_options,
            ),
            cache,
            canonical_paths,
            package_route_resolver,
            import_session,
        );
        import_time += import_start.elapsed();
        package_routes.extend(registered.package_routes);
        explicit_program_declarations = registered.program_declarations;
    }
    let project_root = resolve_project_root_with_boundary(
        program_tsconfig_path.as_deref(),
        cwd,
        &candidate.files,
        tsconfig_boundary,
    );
    let storage_owner = resolve_project_root_with_boundary(
        program_tsconfig_path.as_deref(),
        cwd,
        &candidate.inputs,
        tsconfig_boundary,
    );
    let logical_program_root = logical_program_root.unwrap_or(storage_owner);
    resolve::retain_project_files(
        &mut candidate.files,
        &candidate.inputs,
        &explicit_program_declarations,
        &project_root,
    );
    // The declared sources still shaped the project root above, so their
    // declarations mirror where their projections would have.
    if !declared.is_empty() {
        candidate
            .files
            .retain(|file| !declared.contains(&canonical_paths.canonicalize(file)));
    }
    if candidate.files.is_empty() {
        return Ok(ProgramPreparation {
            execution: None,
            excluded_explicit_inputs: false,
        });
    }

    let nuxt_project_root = resolve_program_nuxt_project_root(
        cwd,
        &project_root,
        program_tsconfig_path.as_deref(),
        &candidate.inputs,
        canonical_paths,
    );

    sort_package_route_bindings(&mut package_routes);
    let discover_global_component_declarations =
        !args.patterns.is_empty() && program_tsconfig_path.is_none();
    let emits_declarations = args.declaration
        || program_tsconfig_path
            .as_deref()
            .is_some_and(|config| referenced.contains(config));
    let plan = ProgramPlan::new(
        ProgramExecutionInput {
            files: candidate.files,
            reported_files: candidate.reported,
            package_routes,
            project_root,
            program_root: logical_program_root,
            tsconfig_path: program_tsconfig_path,
            nuxt_project_root,
            package_route_resolver: package_route_resolver.clone(),
            discover_global_component_declarations,
            ensure_included_sources: args.patterns.is_empty(),
            foreign_declarations,
            emits_declarations,
        },
        settings.clone(),
        import_time,
    );
    Ok(ProgramPreparation {
        execution: Some(plan),
        excluded_explicit_inputs: false,
    })
}

fn warn_for_disabled_legacy(requested: bool) {
    if let Some(warning) = disabled_legacy_warning(requested) {
        eprintln!("{warning}");
    }
}

#[cfg(not(feature = "legacy"))]
fn disabled_legacy_warning(requested: bool) -> Option<vize_l0::String> {
    requested.then(|| {
        let style = TextStyle::stderr();
        vize_l0::cstr!(
            "{} a Vue 2 dialect is configured (`typeChecker.legacyVue2` \
             or `vue.version` 2/2.7) but this `vize` build has no legacy Vue support; rebuild \
             with `--features legacy` to enable Vue 2 Options API type checking.",
            style.yellow("warning:")
        )
    })
}

#[cfg(feature = "legacy")]
fn disabled_legacy_warning(_requested: bool) -> Option<vize_l0::String> {
    None
}
