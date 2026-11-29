//! Whether a callee imported from a non-Vue module is Vue's `ref` /
//! `shallowRef`, decided by following the module's re-exports.
//!
//! Projects re-export Vue's factories through their own modules
//! (`export { ref } from 'vue'`, `import { ref } from 'vue'; export { ref }`,
//! `export * from 'vue'`). The walk resolves each specifier the way imported
//! macro types resolve (relative paths, tsconfig `paths`, package entries)
//! until it reaches a module that provides Vue's factories. A module that
//! cannot be resolved or read, defines the name itself, or exports it through
//! two different stars is not Vue's: no report rather than a guess.
//!
//! Many SFCs of a project import their factories from the same module, so each
//! module's export table is parsed once per run ([`ReexportTables`]) and every
//! later decision reads the table.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use oxc_allocator::Allocator;
use oxc_ast::ast::{Declaration, ImportDeclarationSpecifier, Program, Statement};
use oxc_ecmascript::BoundNames;
use oxc_parser::Parser;
use oxc_span::SourceType;
use vize_l0::{CompactString, FxHashMap, FxHashSet};

use super::declarations::vue_factory;
use crate::linter::run_type_sources::{ModuleReader, with_module_reader};
use crate::rules::script::ImportingFile;
use crate::rules::script::composition_api::{
    is_composition_api_module, reexports_vue_ref_factories,
};

/// Modules one decision may visit. Barrel files fan out through `export *`, so
/// the walk is bounded by work rather than by depth alone.
const MAX_MODULES: usize = 32;

/// One module's table, built once. `None` records a module that could not be
/// read or parsed.
type TableCell = OnceLock<Option<ModuleExports>>;

/// The export tables of the modules one run's decisions read, by resolved
/// path. The map lock is held only to find a module's cell; the cell parses
/// the module once, so files reading different modules never wait on each
/// other and concurrent readers of one module share its single parse.
#[derive(Default)]
pub(crate) struct ReexportTables {
    #[expect(
        clippy::disallowed_types,
        reason = "a cell outlives the map lock so its parse runs unlocked"
    )]
    modules: Mutex<FxHashMap<PathBuf, std::sync::Arc<TableCell>>>,
    #[cfg(test)]
    parses: std::sync::atomic::AtomicUsize,
}

impl ReexportTables {
    /// Modules parsed so far.
    #[cfg(test)]
    pub(crate) fn parses(&self) -> usize {
        self.parses.load(std::sync::atomic::Ordering::Relaxed)
    }

    /// What `path` says about `export`, parsing the module on first use.
    fn lookup(&self, modules: ModuleReader<'_>, path: &Path, export: &str) -> Lookup {
        let Some(cell) = self
            .modules
            .lock()
            .ok()
            .map(|mut tables| tables.entry(path.to_path_buf()).or_default().clone())
        else {
            return Lookup::Unreadable;
        };
        let table = cell.get_or_init(|| {
            #[cfg(test)]
            self.parses
                .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            ModuleExports::read(modules, path)
        });
        match table {
            None => Lookup::Unreadable,
            Some(table) if table.replaced => Lookup::Unreadable,
            Some(table) => match table.named.get(export) {
                Some(found) => Lookup::Named(found.clone()),
                None => Lookup::Stars(table.stars.clone()),
            },
        }
    }
}

/// One module's value exports, as far as a factory's origin needs them.
struct ModuleExports {
    named: FxHashMap<CompactString, Export>,
    /// `export * from` specifiers, in source order.
    stars: Vec<CompactString>,
    /// `export =` or unmodeled runtime TS declarations prevent export proof.
    replaced: bool,
}

#[derive(Clone)]
enum Export {
    /// `export { name } from 'specifier'`, or a local re-export of a named
    /// import from `specifier`.
    Forward {
        specifier: CompactString,
        name: CompactString,
    },
    /// Defined by the module itself, or bound to a default or namespace import.
    Own,
}

enum Lookup {
    Unreadable,
    Named(Export),
    Stars(Vec<CompactString>),
}

impl ModuleExports {
    fn read(modules: ModuleReader<'_>, path: &Path) -> Option<Self> {
        let extension = path.extension()?.to_str()?;
        if matches!(extension, "vue" | "cjs" | "cts") {
            return None;
        }
        let source_type = SourceType::from_path(path).ok()?;
        modules
            .with_source(path, |source| {
                let allocator = Allocator::default();
                let parsed = Parser::new(&allocator, source, source_type).parse();
                if parsed.panicked || !parsed.diagnostics.is_empty() {
                    return None;
                }
                // An unmodeled CommonJS implementation can export arbitrary
                // names. Only certified ESM syntax or an ESM-only extension
                // lets an empty table prove a name absent from this branch.
                let esm = matches!(extension, "mjs" | "mts")
                    || parsed.program.body.iter().any(|statement| {
                        matches!(
                            statement,
                            Statement::ImportDeclaration(_)
                                | Statement::ExportNamedDeclaration(_)
                                | Statement::ExportAllDeclaration(_)
                                | Statement::ExportDefaultDeclaration(_)
                        )
                    });
                esm.then(|| Self::collect(&parsed.program))
            })
            .flatten()
    }

    fn collect(program: &Program<'_>) -> Self {
        let mut module = Self {
            named: FxHashMap::default(),
            stars: Vec::new(),
            replaced: false,
        };
        for statement in &program.body {
            match statement {
                Statement::ExportNamedDeclaration(declaration)
                    if !declaration.export_kind.is_type() =>
                {
                    if let Some(declared) = &declaration.declaration {
                        // BoundNames does not model runtime TypeScript
                        // declarations. Their value exports may shadow stars;
                        // abstain rather than treating an omitted name absent.
                        if matches!(
                            declared,
                            Declaration::TSEnumDeclaration(_)
                                | Declaration::TSModuleDeclaration(_)
                                | Declaration::TSImportEqualsDeclaration(_)
                        ) {
                            module.replaced = true;
                        }
                        declared.bound_names(&mut |binding| {
                            module
                                .named
                                .insert(binding.name.as_str().into(), Export::Own);
                        });
                    }
                    for specifier in &declaration.specifiers {
                        if specifier.export_kind.is_type() {
                            continue;
                        }
                        let local = specifier.local.name();
                        let export = match &declaration.source {
                            Some(source) => Export::Forward {
                                specifier: source.value.as_str().into(),
                                name: local.as_str().into(),
                            },
                            None => imported_binding(program, local.as_str()),
                        };
                        module
                            .named
                            .insert(specifier.exported.name().as_str().into(), export);
                    }
                }
                Statement::ExportAllDeclaration(declaration)
                    if !declaration.export_kind.is_type() =>
                {
                    if let Some(exported) = &declaration.exported {
                        // A namespace object is an explicit value, not a star
                        // through which another branch may supply a factory.
                        module
                            .named
                            .insert(exported.name().as_str().into(), Export::Own);
                    } else {
                        module.stars.push(declaration.source.value.as_str().into());
                    }
                }
                Statement::ExportDefaultDeclaration(_) => {
                    module.named.insert("default".into(), Export::Own);
                }
                Statement::TSExportAssignment(_) => module.replaced = true,
                _ => {}
            }
        }
        module
    }
}

/// `export { local }` without a source: a forward when `local` is a named
/// import, the module's own binding otherwise.
fn imported_binding(program: &Program<'_>, local: &str) -> Export {
    for statement in &program.body {
        let Statement::ImportDeclaration(import) = statement else {
            continue;
        };
        if import.import_kind.is_type() {
            continue;
        }
        for specifier in import.specifiers.iter().flatten() {
            if specifier.local().name != local {
                continue;
            }
            return match specifier {
                ImportDeclarationSpecifier::ImportSpecifier(specifier)
                    if !specifier.import_kind.is_type() =>
                {
                    Export::Forward {
                        specifier: import.source.value.as_str().into(),
                        name: specifier.imported.name().as_str().into(),
                    }
                }
                _ => Export::Own,
            };
        }
    }
    Export::Own
}

/// What `export` resolves to in Vue's ref-factory terms.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Origin {
    Vue(&'static str),
    /// The module was read and does not export the name.
    Absent,
    /// Anything else: a local definition, an unreadable module, an ambiguity.
    Other,
}

/// The Vue factory `export` of `specifier`, imported by `file`, re-exports.
pub(super) fn imported_factory(
    file: ImportingFile<'_>,
    specifier: &str,
    export: &str,
) -> Option<&'static str> {
    with_module_reader(file.sources, file.filename, |importer, modules, tables| {
        let mut walk = Walk {
            modules,
            tables,
            budget: MAX_MODULES,
            active: FxHashSet::default(),
        };
        match walk.origin(importer, specifier, export) {
            Origin::Vue(factory) => Some(factory),
            Origin::Absent | Origin::Other => None,
        }
    })
}

struct Walk<'s> {
    modules: ModuleReader<'s>,
    tables: &'s ReexportTables,
    budget: usize,
    /// A cycle contributes no binding of its own; its other stars still run.
    active: FxHashSet<(PathBuf, CompactString)>,
}

impl Walk<'_> {
    fn origin(&mut self, importer: &Path, specifier: &str, export: &str) -> Origin {
        if (is_composition_api_module(specifier) || reexports_vue_ref_factories(specifier))
            && let Some(factory) = vue_factory(export)
        {
            return Origin::Vue(factory);
        }
        if self.budget == 0 {
            return Origin::Other;
        }
        self.budget -= 1;
        let Some(path) = self.modules.resolve(importer, specifier) else {
            return Origin::Other;
        };
        let key = (path.clone(), CompactString::new(export));
        if !self.active.insert(key.clone()) {
            return Origin::Absent;
        }
        // For other Vue names, inspect its actual value exports too. A missing
        // name may let a later star provide an alias; a real non-factory export
        // or an unreadable entry must still reject the identity.
        let origin = match self.tables.lookup(self.modules, &path, export) {
            Lookup::Unreadable | Lookup::Named(Export::Own) => Origin::Other,
            Lookup::Named(Export::Forward { specifier, name }) => {
                self.origin(&path, specifier.as_str(), name.as_str())
            }
            Lookup::Stars(stars) => self.star_origin(&path, &stars, export),
        };
        self.active.remove(&key);
        origin
    }

    /// An explicit export wins over every star; two stars providing the name
    /// are ambiguous unless they reach the same Vue factory.
    fn star_origin(&mut self, path: &Path, stars: &[CompactString], export: &str) -> Origin {
        let mut found = Origin::Absent;
        for star in stars {
            match self.origin(path, star.as_str(), export) {
                Origin::Absent => {}
                Origin::Vue(factory) if matches!(found, Origin::Absent) => {
                    found = Origin::Vue(factory);
                }
                origin @ Origin::Vue(_) if origin == found => {}
                Origin::Vue(_) | Origin::Other => return Origin::Other,
            }
        }
        found
    }
}
