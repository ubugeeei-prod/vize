//! Produce the scoped declaration world used by public Alpha summaries.

#![expect(
    clippy::disallowed_types,
    reason = "source snapshots lend shared immutable Arc module text to the parser"
)]

mod cells;
#[cfg(test)]
mod concurrent_walk_tests;
#[cfg(test)]
mod overlay_tests;
mod parse;
#[cfg(test)]
mod scoped_props_tests;
#[cfg(test)]
mod snapshot_cache_tests;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod union_props_tests;
#[cfg(test)]
mod with_defaults_tests;

use oxc_span::SourceType;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use vize_carton::{FxHashSet, cstr};
use vize_croquis::types::ResolvedTypeWorld;
use vize_croquis::types::world::{TypeExportBinding, TypeModule, TypeModuleReference};
use vize_l1::embed::shared_program::ScriptParses;

use super::external_types::resolution::path_key;
use super::{ScriptCompileContext, TypeSourceSnapshot};
use cells::Follow;
pub(super) use cells::{ResolvedSlot, Wanted};

pub(super) const MAX_MODULES: usize = 512;
type ModuleSource = (Arc<str>, bool);
type ParsedTypeModule = (TypeModule, FxHashSet<vize_carton::CompactString>);

/// One module with every import, export and star-export target resolved
/// against a snapshot, plus the modules the world walk follows from it.
/// Resolution depends only on the module's own path and the snapshot, never
/// on the root component, so one resolution serves every world of a snapshot.
#[derive(Debug)]
pub(super) struct ResolvedDependency {
    module: Arc<TypeModule>,
    follow: Vec<Follow>,
    /// Whether a walk has offered `follow` to walks that would otherwise wait.
    offered: AtomicBool,
}

impl ResolvedDependency {
    /// Offer `follow` the first time a walk queues it with room to visit it
    /// all. A walk this close to its module cap may stop before the modules it
    /// queued, so it leaves them to whichever walk visits them.
    fn offer(&self, visited: usize, queued: usize, sources: &TypeSourceSnapshot) {
        if !self.follow.is_empty()
            && visited.saturating_add(queued) <= MAX_MODULES
            && !self.offered.swap(true, Ordering::AcqRel)
        {
            cells::want(&self.follow, sources);
        }
    }
}

impl ScriptCompileContext {
    /// Retain real module/export identities separately from the compatibility
    /// resolver's flat name maps. The root is the current in-memory script.
    pub fn resolve_type_world(
        &self,
        filename: &str,
        normal_script: Option<&str>,
    ) -> ResolvedTypeWorld {
        self.resolve_type_world_with_syntax(filename, normal_script, filename.ends_with(".tsx"))
    }

    pub fn resolve_type_world_with_syntax(
        &self,
        filename: &str,
        normal_script: Option<&str>,
        is_tsx: bool,
    ) -> ResolvedTypeWorld {
        self.resolve_type_world_with_sources(
            filename,
            normal_script,
            is_tsx,
            &TypeSourceSnapshot::default(),
        )
    }

    pub fn resolve_type_world_with_sources(
        &self,
        filename: &str,
        normal_script: Option<&str>,
        is_tsx: bool,
        sources: &TypeSourceSnapshot,
    ) -> ResolvedTypeWorld {
        self.resolve_type_world_with_parses(None, filename, normal_script, is_tsx, sources)
    }

    /// [`Self::resolve_type_world_with_sources`], reading the root script
    /// through the projection's shared parses when given.
    pub fn resolve_type_world_with_parses(
        &self,
        parses: Option<&ScriptParses<'_>>,
        filename: &str,
        normal_script: Option<&str>,
        is_tsx: bool,
        sources: &TypeSourceSnapshot,
    ) -> ResolvedTypeWorld {
        walk_world(
            self.root_module(parses, filename, normal_script, is_tsx, sources),
            sources,
        )
    }

    /// The root script alone when `settled` accepts it, the full world
    /// otherwise.
    ///
    /// In the root-only world no import is resolved, followed or read, so a
    /// lookup that reaches one answers `MissingModule`. A property resolution
    /// over it is therefore `complete` only when it never left the root
    /// script, and that answer equals the full world's: the root module is
    /// the same parse, and its own declarations shadow every import.
    ///
    /// The root-only world holds no imported module, so it must not reach a
    /// reader that resolves member types across modules.
    pub(crate) fn resolve_type_world_beyond_root(
        &self,
        parses: Option<&ScriptParses<'_>>,
        filename: &str,
        normal_script: Option<&str>,
        is_tsx: bool,
        sources: &TypeSourceSnapshot,
        settled: impl FnOnce(&ResolvedTypeWorld) -> bool,
    ) -> ResolvedTypeWorld {
        let root = self.root_module(parses, filename, normal_script, is_tsx, sources);
        let mut world = ResolvedTypeWorld {
            root_module: root.1.clone(),
            ..ResolvedTypeWorld::default()
        };
        world
            .modules
            .insert(root.1.clone(), Arc::new(root.2.0.clone()));
        if settled(&world) {
            return world;
        }
        walk_world(root, sources)
    }

    // Root text belongs to this caller, including unsaved buffers and
    // combined normal/setup scripts. Never reuse it by path. Immutable
    // snapshot dependencies share one resolved module per snapshot.
    fn root_module(
        &self,
        parses: Option<&ScriptParses<'_>>,
        filename: &str,
        normal_script: Option<&str>,
        is_tsx: bool,
        sources: &TypeSourceSnapshot,
    ) -> RootModule {
        let path = sources.public_identity(Path::new(filename));
        let root_module = path_key(&path);
        let source = normal_script.map_or_else(
            || self.source.clone(),
            |normal| cstr!("{normal}\n{}", self.source),
        );
        let parsed = parse::parse_shared_module(parses, &source, source_type(is_tsx));
        (path, root_module, parsed)
    }
}

/// The root script's identity, module key and parse.
type RootModule = (PathBuf, vize_carton::CompactString, ParsedTypeModule);

fn walk_world(root: RootModule, sources: &TypeSourceSnapshot) -> ResolvedTypeWorld {
    let (path, root_module, (module, needed_imports)) = root;
    let mut world = ResolvedTypeWorld {
        root_module: root_module.clone(),
        ..ResolvedTypeWorld::default()
    };
    let root = Arc::new(resolve_module_targets(
        module,
        &needed_imports,
        &path,
        sources,
    ));
    world.modules.insert(root_module, Arc::clone(&root.module));
    let mut walk = Walk::default();
    walk.queue(root, world.modules.len(), sources);
    // Every visited module enters `world.modules`, so its keys are the
    // visited set.
    while let Some((dependency, index)) = walk.next() {
        let Some(follow) = walk
            .held
            .get(dependency)
            .and_then(|dependency| dependency.follow.get(index))
        else {
            continue;
        };
        if world.modules.contains_key(follow.identity.as_str()) {
            continue;
        }
        let identity = follow.identity.clone();
        if world.modules.len() >= MAX_MODULES {
            world
                .modules
                .insert(identity, Arc::new(TypeModule::default()));
            continue;
        }
        let Some(resolved) = cells::read(follow, sources, resolve_dependency) else {
            world
                .modules
                .insert(identity, Arc::new(TypeModule::default()));
            continue;
        };
        world.modules.insert(identity, Arc::clone(&resolved.module));
        walk.queue(resolved, world.modules.len(), sources);
    }
    world
}

/// One world's depth-first stack over the follow lists of the modules it
/// visited, popped in the order a stack of every single follow pops.
#[derive(Default)]
struct Walk {
    held: Vec<Arc<ResolvedDependency>>,
    /// A held module and how many of its follows remain, the next one last.
    pending: Vec<(usize, usize)>,
    /// Follows still pending across `pending`.
    queued: usize,
}

impl Walk {
    fn queue(
        &mut self,
        dependency: Arc<ResolvedDependency>,
        visited: usize,
        sources: &TypeSourceSnapshot,
    ) {
        let count = dependency.follow.len();
        self.queued += count;
        dependency.offer(visited, self.queued, sources);
        if count > 0 {
            self.pending.push((self.held.len(), count));
            self.held.push(dependency);
        }
    }

    fn next(&mut self) -> Option<(usize, usize)> {
        let (dependency, left) = self.pending.last_mut()?;
        *left = left.saturating_sub(1);
        let next = (*dependency, *left);
        if *left == 0 {
            self.pending.pop();
        }
        self.queued = self.queued.saturating_sub(1);
        Some(next)
    }
}

/// Fill every target of a freshly parsed module and record, in the order the
/// walk pushes them, the modules it follows from here. Imports are followed
/// only when the module references them in a type position; exports, star
/// exports and `import()` types are always followed.
fn resolve_module_targets(
    mut module: TypeModule,
    needed_imports: &FxHashSet<vize_carton::CompactString>,
    path: &Path,
    sources: &TypeSourceSnapshot,
) -> ResolvedDependency {
    let mut follow = Vec::new();
    for (local, import) in &mut module.imports {
        resolve_target(
            &mut import.target,
            path,
            &mut follow,
            needed_imports.contains(local),
            sources,
        );
    }
    for export in module.exports.values_mut() {
        match export {
            TypeExportBinding::Forward { target, .. } | TypeExportBinding::Namespace(target) => {
                resolve_target(target, path, &mut follow, true, sources);
            }
            TypeExportBinding::Local(local) => {
                if let Some(import) = module.imports.get(local)
                    && let Some(target) = &import.target.module
                {
                    follow.push(Follow::new(PathBuf::from(target.as_str())));
                }
            }
        }
    }
    for target in &mut module.star_exports {
        resolve_target(target, path, &mut follow, true, sources);
    }
    for target in module.direct_imports.values_mut() {
        resolve_target(target, path, &mut follow, true, sources);
    }
    ResolvedDependency {
        module: Arc::new(module),
        follow,
        offered: AtomicBool::new(false),
    }
}

/// Reuse the same canonical target and follow-order policy without entering
/// the legacy shared-parse/cache path or minting facts from its public rows.
#[cfg(feature = "original-type-snapshot")]
pub(super) fn resolve_original_module_targets(
    module: TypeModule,
    needed_imports: &FxHashSet<vize_carton::CompactString>,
    path: &Path,
    sources: &TypeSourceSnapshot,
) -> (Arc<TypeModule>, Vec<PathBuf>) {
    let resolved = resolve_module_targets(module, needed_imports, path, sources);
    (
        resolved.module,
        resolved.follow.into_iter().map(Follow::into_path).collect(),
    )
}

fn resolve_dependency(
    path: &Path,
    sources: &TypeSourceSnapshot,
) -> Option<Arc<ResolvedDependency>> {
    let (module, needed_imports) =
        read_module_source(path, sources).map(|(source, is_tsx)| parse_source(&source, is_tsx))?;
    Some(Arc::new(resolve_module_targets(
        module,
        &needed_imports,
        path,
        sources,
    )))
}

fn parse_source(source: &str, is_tsx: bool) -> ParsedTypeModule {
    parse::parse_module(source, source_type(is_tsx))
}

fn source_type(is_tsx: bool) -> SourceType {
    if is_tsx {
        SourceType::tsx()
    } else {
        SourceType::ts()
    }
}

fn resolve_target(
    target: &mut TypeModuleReference,
    current: &Path,
    follow: &mut Vec<Follow>,
    should_follow: bool,
    sources: &TypeSourceSnapshot,
) {
    if let Some(path) = sources.resolve_import_from_identity(current, &target.specifier) {
        let follows = Follow::new(path);
        target.module = Some(follows.identity.clone());
        if should_follow {
            follow.push(follows);
        }
    }
}

fn read_module_source(path: &Path, sources: &TypeSourceSnapshot) -> Option<ModuleSource> {
    let source = sources.read_identity(path.to_path_buf())?;
    if path.extension().is_some_and(|ext| ext == "vue") {
        let descriptor = crate::parse_sfc(&source, crate::SfcParseOptions::default()).ok()?;
        let is_tsx = descriptor
            .script
            .as_ref()
            .is_some_and(|script| script.lang.as_deref() == Some("tsx"))
            || descriptor
                .script_setup
                .as_ref()
                .is_some_and(|script| script.lang.as_deref() == Some("tsx"));
        return Some((
            Arc::from(
                cstr!(
                    "{}\n{}",
                    descriptor
                        .script
                        .as_ref()
                        .map_or("", |script| script.content.as_ref()),
                    descriptor
                        .script_setup
                        .as_ref()
                        .map_or("", |script| script.content.as_ref()),
                )
                .as_str(),
            ),
            is_tsx,
        ));
    }
    Some((
        source,
        path.extension()
            .is_some_and(|ext| ext == "tsx" || ext == "jsx"),
    ))
}
