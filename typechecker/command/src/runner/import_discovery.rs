//! The first import walk of each program, and what it says about the programs
//! it references.

use std::{
    path::{Path, PathBuf},
    time::{Duration, Instant},
};

use vize_shared_lib::{FxHashMap, FxHashSet};

use super::{
    default_imports::{LocalImportContext, register_transitive_local_imports_with_session},
    programs::ProgramCandidate,
};
use vize_typechecker_input::{
    imports::{ImportFileOptions, LocalImportSession},
    path_cache::CanonicalPathCache,
    tsconfig_inputs::{
        TsconfigInputCache, partition_program_owned_sources, referenced_projects,
        tsconfig_allows_js,
    },
};

/// The caches every program of one check shares while it is prepared.
pub(super) struct PreparationCaches<'a> {
    pub(super) inputs: &'a mut TsconfigInputCache,
    pub(super) canonical_paths: &'a mut CanonicalPathCache,
    pub(super) package_routes: &'a mut vize_typechecker::PackageRouteResolver,
    pub(super) imports: &'a mut LocalImportSession,
}

/// What a program's own files import, directly and through one another.
#[derive(Default)]
pub(super) struct DiscoveredImports {
    /// The program's files, followed by the imports that join them.
    pub(super) files: Vec<PathBuf>,
    pub(super) authored: Vec<PathBuf>,
    pub(super) package_routes: Vec<vize_typechecker::PackageRouteBinding>,
    pub(super) time: Duration,
}

pub(super) fn import_options(
    tsconfig_path: Option<&Path>,
    include_jsx: bool,
    inputs: &mut TsconfigInputCache,
) -> ImportFileOptions {
    ImportFileOptions {
        include_js: tsconfig_path.is_some_and(|path| tsconfig_allows_js(path, inputs)),
        include_jsx,
    }
}

/// Walk the imports of `files` as the program of `tsconfig_path` sees them.
/// The caller has begun that program in the import session.
pub(super) fn discover_imports(
    mut files: Vec<PathBuf>,
    cwd: &Path,
    tsconfig_path: Option<&Path>,
    import_options: ImportFileOptions,
    caches: &mut PreparationCaches<'_>,
) -> DiscoveredImports {
    let start = Instant::now();
    let discovered = register_transitive_local_imports_with_session(
        &mut files,
        LocalImportContext {
            cwd,
            tsconfig_path,
            import_options,
        },
        caches.canonical_paths,
        caches.package_routes,
        caches.imports,
    );
    DiscoveredImports {
        files,
        authored: discovered.authored,
        package_routes: discovered.package_routes,
        time: start.elapsed(),
    }
}

/// The programs that reference another program of this check.
///
/// Emitting declarations costs about as much as a check, so a referenced
/// program emits them only when an importer reads one. That is known from the
/// importer's own import walk, which runs here first and is kept for it.
#[derive(Default)]
pub(super) struct Importers {
    /// The importers that are not prepared yet.
    programs: Vec<Importer>,
    discovered: FxHashMap<PathBuf, Discovered>,
}

struct Importer {
    config: PathBuf,
    files: Vec<PathBuf>,
    references: Vec<PathBuf>,
}

struct Discovered {
    imports: DiscoveredImports,
    /// The programs that own a source the importer reads.
    owners: FxHashSet<PathBuf>,
}

impl Importers {
    pub(super) fn new(candidates: &[ProgramCandidate], inputs: &mut TsconfigInputCache) -> Self {
        let programs = candidates
            .iter()
            .filter(|candidate| candidate.rebuild_supporting_files)
            .filter_map(|candidate| {
                let config = candidate.tsconfig_path.clone()?;
                let references = referenced_projects(&config, inputs);
                (!references.is_empty()).then(|| Importer {
                    config,
                    files: candidate.files.clone(),
                    references,
                })
            })
            .collect();
        Self {
            programs,
            discovered: FxHashMap::default(),
        }
    }

    /// `config` is prepared next: hand over the walk [`Self::read`] did for it.
    pub(super) fn begin(&mut self, config: Option<&Path>) -> Option<DiscoveredImports> {
        let config = config?;
        self.programs.retain(|importer| importer.config != config);
        self.discovered
            .remove(config)
            .map(|discovered| discovered.imports)
    }

    /// Whether a program still to come imports a source that `owner` owns.
    pub(super) fn read(
        &mut self,
        owner: &Path,
        cwd: &Path,
        include_jsx: bool,
        caches: &mut PreparationCaches<'_>,
    ) -> bool {
        let Self {
            programs,
            discovered,
        } = self;
        programs.iter().any(|importer| {
            if !importer.references.iter().any(|config| config == owner) {
                return false;
            }
            let config = &importer.config;
            discovered
                .entry(config.clone())
                .or_insert_with(|| {
                    caches.imports.begin_program(caches.package_routes);
                    let options = import_options(Some(config), include_jsx, caches.inputs);
                    let files = importer.files.clone();
                    let imports = discover_imports(files, cwd, Some(config), options, caches);
                    let (_, foreign) = partition_program_owned_sources(
                        Some(config),
                        imports.authored.clone(),
                        caches.inputs,
                    );
                    Discovered {
                        imports,
                        owners: foreign.into_iter().map(|source| source.owner).collect(),
                    }
                })
                .owners
                .contains(owner)
        })
    }
}
