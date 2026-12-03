//! Opt-in worlds from actual original Program/SFC owners and one immutable
//! source snapshot. The compatibility facade cannot enter this constructor.
//! This local Rc cache is separate from the existing concurrent public cache;
//! it makes no Send, compiler-default, allocation or performance claim.
#![expect(
    clippy::disallowed_types,
    reason = "one immutable snapshot owns shared source and module rows"
)]
mod load;
mod query;
#[cfg(test)]
mod tests;

use super::{
    TypeSourceSnapshot,
    external_types::resolution::path_key,
    type_world::{MAX_MODULES, resolve_original_module_targets},
};
use std::{
    cell::RefCell,
    path::{Path, PathBuf},
    rc::Rc,
    sync::Arc,
};
use vize_carton::{CompactString, FxHashMap};
use vize_l0::Allocator;
use vize_l1::embed::authored_program::{AuthoredProgram, declarations::DeclarationSyntaxError};
use vize_l1_to_l2::{
    native_file::NativeSfcObservation,
    script_type_world::{
        OriginalSfcTypeModule, OriginalTypeDeclarations, RetainedSfcTypeModule, SfcTypeModuleError,
    },
};
use vize_l2::analysis::type_world::TypeModule;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeTypeWorldError {
    MissingRoot,
    ForeignSnapshot,
    ForeignSource,
    RetargetedRoot,
    RootSyntax(SfcTypeModuleError),
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeTypeQueryError {
    ForeignWorld,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativeTypeModuleFailure {
    MissingSource,
    UnsupportedProfile,
    SourceFrame,
    ScriptSyntax(DeclarationSyntaxError),
    SfcSyntax(SfcTypeModuleError),
    ModuleLimit,
}

/// Captures this snapshot's actual canonical root and shared text. Its private
/// fields bind the text version; observing a copied/equal string cannot join it.
pub struct NativeTypeSource<'s> {
    snapshot: &'s TypeSourceSnapshot,
    requested: PathBuf,
    path: PathBuf,
    source: Arc<str>,
}
impl NativeTypeSource<'_> {
    pub fn source(&self) -> &str {
        &self.source
    }
    pub fn path(&self) -> &Path {
        &self.path
    }
}

/// One original parser owner for each dependency in this exact snapshot/arena.
/// Parsed failures are retained too, with full diagnostics and source text.
pub struct NativeTypeSnapshot<'s, 'a> {
    sources: &'s TypeSourceSnapshot,
    arena: &'a Allocator,
    dependencies: RefCell<FxHashMap<PathBuf, Rc<Dependency<'a>>>>,
}
enum OriginalDependency<'a> {
    Script {
        original: AuthoredProgram<'a>,
        facts: Result<OriginalTypeDeclarations, DeclarationSyntaxError>,
    },
    Sfc {
        original: Rc<NativeSfcObservation<'a>>,
        facts: Result<RetainedSfcTypeModule<'a>, SfcTypeModuleError>,
    },
    Unavailable(NativeTypeModuleFailure),
}
struct Dependency<'a> {
    source: Option<Arc<str>>,
    original: OriginalDependency<'a>,
    rows: Arc<TypeModule>,
    follow: Vec<PathBuf>,
}
impl Dependency<'_> {
    fn failure(&self) -> Option<NativeTypeModuleFailure> {
        match &self.original {
            OriginalDependency::Script {
                facts: Err(error), ..
            } => Some(NativeTypeModuleFailure::ScriptSyntax(*error)),
            OriginalDependency::Sfc {
                facts: Err(error), ..
            } => Some(NativeTypeModuleFailure::SfcSyntax(*error)),
            OriginalDependency::Unavailable(error) => Some(*error),
            _ => None,
        }
    }
}

/// Query owners remain borrowed/retained independently of mutable public maps.
pub struct NativeTypeWorld<'s, 'o, 'r, 'a> {
    snapshot: &'s TypeSourceSnapshot,
    root_source: Arc<str>,
    root_identity: CompactString,
    root: OriginalSfcTypeModule<'o, 'r>,
    root_rows: Arc<TypeModule>,
    dependencies: FxHashMap<CompactString, Rc<Dependency<'a>>>,
}
impl<'s, 'a> NativeTypeSnapshot<'s, 'a> {
    pub fn new(sources: &'s TypeSourceSnapshot, arena: &'a Allocator) -> Self {
        Self {
            sources,
            arena,
            dependencies: RefCell::new(FxHashMap::default()),
        }
    }
    pub fn capture_root(&self, path: &Path) -> Result<NativeTypeSource<'s>, NativeTypeWorldError> {
        let identity = self.sources.public_identity(path);
        let source = self
            .sources
            .read_identity(identity.clone())
            .ok_or(NativeTypeWorldError::MissingRoot)?;
        Ok(NativeTypeSource {
            snapshot: self.sources,
            requested: path.to_path_buf(),
            path: identity,
            source,
        })
    }
    pub fn observe<'o, 'r>(
        &self,
        source: &NativeTypeSource<'s>,
        original: &'o NativeSfcObservation<'r>,
    ) -> Result<NativeTypeWorld<'s, 'o, 'r, 'a>, NativeTypeWorldError> {
        if !core::ptr::eq(source.snapshot, self.sources) {
            return Err(NativeTypeWorldError::ForeignSnapshot);
        }
        if self.sources.public_identity(&source.requested) != source.path {
            return Err(NativeTypeWorldError::RetargetedRoot);
        }
        let captured = self
            .sources
            .read_identity(source.path.clone())
            .ok_or(NativeTypeWorldError::MissingRoot)?;
        if !Arc::ptr_eq(&captured, &source.source)
            || !core::ptr::eq(original.l1ir().source(), source.source.as_ref())
        {
            return Err(NativeTypeWorldError::ForeignSource);
        }
        let root =
            OriginalSfcTypeModule::observe(original).map_err(NativeTypeWorldError::RootSyntax)?;
        // Target resolution mutates a private copy; original syntax rows stay
        // immutable. This duplicates raw maps/strings and is unqualified cost.
        let (root_rows, mut pending) = resolve_original_module_targets(
            (*root.compatibility_rows()).clone(),
            root.needed_imports(),
            &source.path,
            self.sources,
        );
        let root_identity = path_key(&source.path);
        let mut dependencies = FxHashMap::default();
        while let Some(path) = pending.pop() {
            let identity = path_key(&path);
            if identity == root_identity || dependencies.contains_key(&identity) {
                continue;
            }
            let dependency = if dependencies.len() + 1 >= MAX_MODULES {
                Rc::new(Dependency {
                    source: None,
                    original: OriginalDependency::Unavailable(NativeTypeModuleFailure::ModuleLimit),
                    rows: Arc::new(TypeModule::default()),
                    follow: Vec::new(),
                })
            } else {
                self.dependency(path)
            };
            pending.extend(dependency.follow.iter().cloned());
            dependencies.insert(identity, dependency);
        }
        // Caller paths refresh identity on every request; a retarget during
        // this build cannot publish an old owner's world under the new path.
        if self.sources.public_identity(&source.requested) != source.path {
            return Err(NativeTypeWorldError::RetargetedRoot);
        }
        Ok(NativeTypeWorld {
            snapshot: self.sources,
            root_source: Arc::clone(&source.source),
            root_identity,
            root,
            root_rows,
            dependencies,
        })
    }
    fn dependency(&self, path: PathBuf) -> Rc<Dependency<'a>> {
        if let Some(dependency) = self.dependencies.borrow().get(&path) {
            return Rc::clone(dependency);
        }
        let dependency = Rc::new(self.load_dependency(&path));
        self.dependencies
            .borrow_mut()
            .insert(path, Rc::clone(&dependency));
        dependency
    }
}

impl<'s, 'o, 'r, 'a> NativeTypeWorld<'s, 'o, 'r, 'a> {
    pub fn root_identity(&self) -> &str {
        &self.root_identity
    }
    pub fn original(&self) -> &'o NativeSfcObservation<'r> {
        self.root.owner()
    }
    pub fn snapshot(&self) -> &TypeSourceSnapshot {
        self.snapshot
    }
    pub fn source(&self) -> &str {
        &self.root_source
    }
    /// The captured dependency bytes and genuine owner remain visible for
    /// diagnostics/custody; neither getter creates a new native world.
    pub fn dependency_source(&self, module: &str) -> Option<&str> {
        self.dependencies.get(module)?.source.as_deref()
    }
    pub fn dependency_program(&self, module: &str) -> Option<&AuthoredProgram<'a>> {
        match &self.dependencies.get(module)?.original {
            OriginalDependency::Script { original, .. } => Some(original),
            _ => None,
        }
    }
    pub fn dependency_sfc(&self, module: &str) -> Option<&NativeSfcObservation<'a>> {
        match &self.dependencies.get(module)?.original {
            OriginalDependency::Sfc { original, .. } => Some(original),
            _ => None,
        }
    }
    pub fn module_failures(&self) -> impl Iterator<Item = (&str, NativeTypeModuleFailure)> {
        self.dependencies
            .iter()
            .filter_map(|(identity, dependency)| {
                dependency.failure().map(|error| (identity.as_str(), error))
            })
    }
    /// Exact existing two-field mutable facade; edits to it do not alter this
    /// immutable carrier or its native query authority.
    pub fn compatibility_world(&self) -> vize_croquis::types::ResolvedTypeWorld {
        let mut modules = self
            .dependencies
            .iter()
            .map(|(identity, dependency)| (identity.clone(), Arc::clone(&dependency.rows)))
            .collect::<FxHashMap<_, _>>();
        modules.insert(self.root_identity.clone(), Arc::clone(&self.root_rows));
        vize_croquis::types::ResolvedTypeWorld {
            root_module: self.root_identity.clone(),
            modules,
        }
    }
}

/// A private query is tied to this exact immutable world, including its root
/// and snapshot; equal declarations in another world do not authorise reuse.
pub struct NativeTypeQuery<'w, 's, 'o, 'r, 'a> {
    world: &'w NativeTypeWorld<'s, 'o, 'r, 'a>,
    declaration: vize_l2::analysis::type_world::TypeDeclarationId,
}
