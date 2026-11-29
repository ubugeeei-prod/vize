use std::fs;
use std::path::{Path, PathBuf};

use vize_l0::FxHashSet;

use super::{
    CollectedRoots,
    collect::path_is_inside_root,
    ignores::{CheckIgnoreSet, retain_unignored},
    input_scope::default_run_scope_counts_files,
    programs::keeps_invocation_program,
};
use crate::commands::check::{
    imports::{
        ImportFileOptions, LocalImportSession, TransitiveLocalImports,
        collect_transitive_local_imports_with_session,
    },
    imports_aliases::PathAliasResolver,
    imports_package_routes::sort_package_route_bindings,
    path_cache::CanonicalPathCache,
    tsconfig_inputs::{
        TsconfigInputCache, collect_ambient_declaration_files, collect_default_check_files,
        collect_hidden_ambient_declaration_files, collect_tsconfig_type_declaration_files,
        resolve_tsconfig_program_inputs, retain_program_owned_sources,
    },
};

pub(super) struct ExplicitAmbientImportContext<'a> {
    project_root: &'a Path,
    cwd: &'a Path,
    tsconfig_path: &'a Path,
    explicit_input_root: &'a Path,
    additional_ambient_declarations: &'a [PathBuf],
    import_options: ImportFileOptions,
}

pub(super) struct RegisteredLocalImports {
    pub(super) authored: Vec<PathBuf>,
    pub(super) package_routes: Vec<vize_canon::PackageRouteBinding>,
}

pub(super) struct RegisteredExplicitAmbientImports {
    pub(super) package_routes: Vec<vize_canon::PackageRouteBinding>,
    /// Declarations reached through the program tsconfig's `files`/`include`.
    /// They are program roots even under an ancestor `node_modules`, so the
    /// runner keeps them past `retain_project_files` like explicit inputs.
    pub(super) program_declarations: Vec<PathBuf>,
}

#[derive(Clone, Copy)]
pub(super) struct DefaultRunFileContext<'a> {
    pub(super) project_root: &'a Path,
    pub(super) cwd: &'a Path,
    pub(super) tsconfig_path: Option<&'a Path>,
    pub(super) import_options: ImportFileOptions,
    pub(super) check_ignore_set: Option<&'a CheckIgnoreSet>,
}

#[derive(Clone, Copy)]
pub(super) struct LocalImportContext<'a> {
    pub(super) cwd: &'a Path,
    pub(super) tsconfig_path: Option<&'a Path>,
    pub(super) import_options: ImportFileOptions,
}

impl<'a> ExplicitAmbientImportContext<'a> {
    pub(super) fn new(
        project_root: &'a Path,
        cwd: &'a Path,
        tsconfig_path: &'a Path,
        explicit_input_root: &'a Path,
        additional_ambient_declarations: &'a [PathBuf],
        import_options: ImportFileOptions,
    ) -> Self {
        Self {
            project_root,
            cwd,
            tsconfig_path,
            explicit_input_root,
            additional_ambient_declarations,
            import_options,
        }
    }
}

#[cfg(test)]
pub(super) fn collect_default_run_files(
    context: DefaultRunFileContext<'_>,
    tsconfig_input_cache: &mut TsconfigInputCache,
    canonical_paths: &mut CanonicalPathCache,
    resolver: &mut vize_canon::PackageRouteResolver,
) -> CollectedRoots {
    let inputs = collect_default_run_inputs(context, tsconfig_input_cache);
    complete_default_run_files(
        inputs,
        context,
        tsconfig_input_cache,
        canonical_paths,
        resolver,
    )
}

/// Default-run roots. A shell that splits into referenced programs drops its
/// own closure, since each program rebuilds one, so only a scope report below
/// the project root still needs it.
pub(super) fn collect_default_roots(
    context: DefaultRunFileContext<'_>,
    tsconfig_input_cache: &mut TsconfigInputCache,
    canonical_paths: &mut CanonicalPathCache,
    resolver: &mut vize_canon::PackageRouteResolver,
) -> CollectedRoots {
    let inputs = collect_default_run_inputs(context, tsconfig_input_cache);
    if inputs.is_empty() || default_run_scope_counts_files(context.cwd, context.project_root) {
        return complete_default_run_files(
            inputs,
            context,
            tsconfig_input_cache,
            canonical_paths,
            resolver,
        );
    }
    let groups = resolve_tsconfig_program_inputs(
        context.tsconfig_path,
        &inputs,
        context.import_options.include_jsx,
        tsconfig_input_cache,
    );
    if keeps_invocation_program(&groups, context.tsconfig_path, canonical_paths) {
        return complete_default_run_files(
            inputs,
            context,
            tsconfig_input_cache,
            canonical_paths,
            resolver,
        );
    }
    CollectedRoots {
        reported: canonical_file_set(&inputs, canonical_paths),
        files: inputs.clone(),
        inputs,
        package_routes: Vec::new(),
    }
}

/// The tsconfig inputs of a default run, before their import closure.
fn collect_default_run_inputs(
    context: DefaultRunFileContext<'_>,
    tsconfig_input_cache: &mut TsconfigInputCache,
) -> Vec<PathBuf> {
    let mut files = vize_l0::profile!(
        "cli.check.collect.tsconfig_files",
        collect_default_check_files(
            context.project_root,
            context.tsconfig_path,
            context.import_options.include_jsx,
            tsconfig_input_cache,
        )
    );
    retain_unignored(&mut files, context.check_ignore_set);
    files
}

/// Extend default-run inputs with their local imports and ambient declarations.
fn complete_default_run_files(
    mut files: Vec<PathBuf>,
    context: DefaultRunFileContext<'_>,
    tsconfig_input_cache: &mut TsconfigInputCache,
    canonical_paths: &mut CanonicalPathCache,
    resolver: &mut vize_canon::PackageRouteResolver,
) -> CollectedRoots {
    let inputs = files.clone();
    let mut reported_files = vize_l0::profile!(
        "cli.check.collect.canonical",
        canonical_file_set(&files, canonical_paths)
    );
    let mut import_session = LocalImportSession::new(resolver);
    let discovered = vize_l0::profile!(
        "cli.check.collect.imports",
        register_transitive_local_imports_with_session(
            &mut files,
            LocalImportContext {
                cwd: context.cwd,
                tsconfig_path: context.tsconfig_path,
                import_options: context.import_options,
            },
            canonical_paths,
            resolver,
            &mut import_session,
        )
    );
    let RegisteredLocalImports {
        mut authored,
        mut package_routes,
    } = discovered;
    // A referenced project's source is reported by its own program (#11642).
    retain_program_owned_sources(
        context.tsconfig_path,
        &mut authored,
        context.import_options.include_jsx,
        tsconfig_input_cache,
    );
    reported_files.extend(canonical_file_set(&authored, canonical_paths));
    let before_ambient_files = files.len();
    vize_l0::profile!(
        "cli.check.collect.ambient",
        register_ambient_declaration_files(
            &mut files,
            context.project_root,
            context.tsconfig_path,
            None,
            tsconfig_input_cache,
        )
    );
    // Imports reached only through hidden ambient declarations provide type
    // context, but are not authored members of the checked program.
    // The first import walk reached a fixpoint. Ambient registration only
    // appends paths, so an unchanged root set cannot discover another edge.
    // Avoid resolving every source/package a second time in ordinary projects.
    if files.len() > before_ambient_files {
        let hidden_discovered = vize_l0::profile!(
            "cli.check.collect.hidden_imports",
            register_transitive_local_imports_with_session(
                &mut files,
                LocalImportContext {
                    cwd: context.cwd,
                    tsconfig_path: context.tsconfig_path,
                    import_options: context.import_options,
                },
                canonical_paths,
                resolver,
                &mut import_session,
            )
        );
        package_routes.extend(hidden_discovered.package_routes);
    }
    sort_package_route_bindings(&mut package_routes);

    CollectedRoots {
        files,
        inputs,
        reported: reported_files,
        package_routes,
    }
}

pub(super) fn register_ambient_declaration_files(
    files: &mut Vec<PathBuf>,
    project_root: &Path,
    tsconfig_path: Option<&Path>,
    solution_inputs: Option<&[PathBuf]>,
    tsconfig_input_cache: &mut TsconfigInputCache,
) {
    let implicit_type_files = collect_tsconfig_type_declaration_files(project_root, tsconfig_path)
        .into_iter()
        .collect::<FxHashSet<_>>();
    for path in collect_hidden_ambient_declaration_files(
        project_root,
        tsconfig_path,
        solution_inputs,
        tsconfig_input_cache,
    ) {
        // TypeScript resolves compilerOptions.types from the mirrored real
        // node_modules tree. Registering those files as virtual sources can
        // shadow a package's .d.mts entry and raise a false TS2688 (#6695).
        if !implicit_type_files.contains(&path) && !files.contains(&path) {
            files.push(path);
        }
    }
}

#[cfg(test)]
pub(super) fn register_explicit_ambient_imports(
    files: &mut Vec<PathBuf>,
    context: ExplicitAmbientImportContext<'_>,
    tsconfig_input_cache: &mut TsconfigInputCache,
    canonical_paths: &mut CanonicalPathCache,
    package_routes: &mut vize_canon::PackageRouteResolver,
) -> Vec<vize_canon::PackageRouteBinding> {
    let mut import_session = LocalImportSession::new(package_routes);
    register_explicit_ambient_imports_with_session(
        files,
        context,
        tsconfig_input_cache,
        canonical_paths,
        package_routes,
        &mut import_session,
    )
    .package_routes
}

pub(super) fn register_explicit_ambient_imports_with_session(
    files: &mut Vec<PathBuf>,
    context: ExplicitAmbientImportContext<'_>,
    tsconfig_input_cache: &mut TsconfigInputCache,
    canonical_paths: &mut CanonicalPathCache,
    package_routes: &mut vize_canon::PackageRouteResolver,
    import_session: &mut LocalImportSession,
) -> RegisteredExplicitAmbientImports {
    let keep_package_local =
        super::resolve::project_root_has_package_boundary(context.project_root);
    // Declarations reached through the program tsconfig's `files`/`include` are
    // program members wherever they live; default runs already keep them past
    // the nearest package root (#5629), so explicit runs must not drop them.
    let mut ambient_declarations = collect_ambient_declaration_files(
        context.project_root,
        Some(context.tsconfig_path),
        tsconfig_input_cache,
    );
    let explicit_program_files = collect_default_check_files(
        context.project_root,
        Some(context.tsconfig_path),
        context.import_options.include_jsx,
        tsconfig_input_cache,
    )
    .into_iter()
    .collect::<FxHashSet<_>>();
    let implicit_type_files =
        collect_tsconfig_type_declaration_files(context.project_root, Some(context.tsconfig_path))
            .into_iter()
            .filter(|path| !explicit_program_files.contains(path))
            .collect::<FxHashSet<_>>();
    ambient_declarations.extend(
        context
            .additional_ambient_declarations
            .iter()
            .filter(|path| !keep_package_local || path.starts_with(context.project_root))
            .cloned(),
    );
    ambient_declarations.sort();
    ambient_declarations.dedup();
    ambient_declarations.retain(|path| !implicit_type_files.contains(path));
    let program_ambient_declarations = ambient_declarations
        .iter()
        .filter(|path| should_register_explicit_ambient_declaration(path))
        .cloned()
        .collect::<Vec<_>>();
    let mut discovered = collect_local_imports_with_session(
        &ambient_declarations,
        context.cwd,
        Some(context.tsconfig_path),
        context.import_options,
        canonical_paths,
        package_routes,
        import_session,
    );
    discovered
        .registrations
        .retain(|path| local_import_is_allowed(path, Some(context.explicit_input_root), true));
    files.extend(discovered.registrations);
    files.extend(program_ambient_declarations.iter().cloned());
    files.sort();
    files.dedup();
    RegisteredExplicitAmbientImports {
        package_routes: discovered.package_routes,
        program_declarations: program_ambient_declarations,
    }
}

fn should_register_explicit_ambient_declaration(path: &Path) -> bool {
    let Ok(content) = fs::read_to_string(path) else {
        return true;
    };
    !is_non_module_vue_ambient_declaration(&content)
}

fn is_non_module_vue_ambient_declaration(content: &str) -> bool {
    contains_vue_module_declaration(content) && !has_external_module_marker(content)
}

fn contains_vue_module_declaration(content: &str) -> bool {
    content.contains("declare module \"vue\"") || content.contains("declare module 'vue'")
}

fn has_external_module_marker(content: &str) -> bool {
    content.lines().any(|line| {
        let line = line.trim_start();
        line.starts_with("import ")
            || line.starts_with("import\"")
            || line.starts_with("import'")
            || line.starts_with("export {}")
            || line.starts_with("export{}")
    })
}

pub(super) fn canonical_file_set(
    files: &[PathBuf],
    canonical_paths: &mut CanonicalPathCache,
) -> FxHashSet<PathBuf> {
    files
        .iter()
        .map(|path| canonical_paths.canonicalize(path))
        .collect()
}

pub(super) fn register_transitive_local_imports_with_session(
    files: &mut Vec<PathBuf>,
    context: LocalImportContext<'_>,
    canonical_paths: &mut CanonicalPathCache,
    package_routes: &mut vize_canon::PackageRouteResolver,
    import_session: &mut LocalImportSession,
) -> RegisteredLocalImports {
    let discovered = collect_local_imports_with_session(
        files,
        context.cwd,
        context.tsconfig_path,
        context.import_options,
        canonical_paths,
        package_routes,
        import_session,
    );
    // The explicit-root boundary constrains user-selected roots and files that
    // enter Vize's mirror. It must not hide authored modules that TypeScript
    // legitimately resolves in place outside that boundary.
    let TransitiveLocalImports {
        registrations,
        authored,
        package_routes,
    } = discovered;
    append_local_imports(files, registrations);
    RegisteredLocalImports {
        authored,
        package_routes,
    }
}

fn collect_local_imports_with_session(
    roots: &[PathBuf],
    cwd: &Path,
    tsconfig_path: Option<&Path>,
    import_options: ImportFileOptions,
    canonical_paths: &mut CanonicalPathCache,
    package_routes: &mut vize_canon::PackageRouteResolver,
    import_session: &mut LocalImportSession,
) -> TransitiveLocalImports {
    let aliases = PathAliasResolver::from_tsconfig(tsconfig_path);
    collect_transitive_local_imports_with_session(
        roots,
        cwd,
        canonical_paths,
        import_options,
        Some(&aliases),
        package_routes,
        import_session,
    )
}

fn append_local_imports(files: &mut Vec<PathBuf>, discovered: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut appended = Vec::new();
    let mut known: FxHashSet<PathBuf> = files.iter().cloned().collect();
    for path in discovered {
        if known.insert(path.clone()) {
            files.push(path.clone());
            appended.push(path);
        }
    }
    files.sort();
    files.dedup();
    appended
}

fn local_import_is_allowed(
    path: &Path,
    explicit_input_root: Option<&Path>,
    validate_inputs: bool,
) -> bool {
    !validate_inputs || explicit_input_root.is_none_or(|root| path_is_inside_root(root, path))
}

#[cfg(test)]
mod shell_tests;
#[cfg(test)]
mod tests;
