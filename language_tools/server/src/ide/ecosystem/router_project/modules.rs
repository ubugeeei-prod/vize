//! The host's bounded sources and original platform-relative path resolution.

use std::cell::OnceCell;
use std::path::{Component, Path, PathBuf};

use oxc_span::SourceType;
use vize_ir_l1::embed::authored_program::AuthoredProgram;
use vize_ir_l2::framework::vue_router::{Module, ModuleSyntax, Programs, RouteFacts};
use vize_shared_lib::{Allocator, FxHashMap, SourceRoot, String};

use super::{ProjectRoute, SCRIPT_EXTENSIONS};

const RESOLVE_EXTENSIONS: &[&str] = &[
    ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".vue",
];

struct SourceModule {
    path: String,
    key: String,
    source: std::string::String,
    profile: SourceType,
}

#[derive(Default)]
pub(super) struct ModuleSources {
    entries: Vec<SourceModule>,
    by_key: FxHashMap<String, usize>,
}

impl ModuleSources {
    pub(super) fn add(&mut self, path: &str, source: std::string::String) {
        let Some(extension) = Path::new(path).extension().and_then(|value| value.to_str()) else {
            return;
        };
        if !SCRIPT_EXTENSIONS.contains(&extension) || source.len() > u32::MAX as usize {
            return;
        }
        let key = normalize(Path::new(path));
        if self.by_key.contains_key(key.as_str()) {
            return;
        }
        self.by_key.insert(key.clone(), self.entries.len());
        self.entries.push(SourceModule {
            path: String::new(path.strip_prefix("./").unwrap_or(path)),
            key,
            source,
            profile: SourceType::from_path(path).unwrap_or_else(|_| SourceType::ts()),
        });
    }

    pub(super) fn routes(&self) -> Vec<ProjectRoute> {
        let arena = Allocator::default();
        let programs = NativePrograms::new(self, &arena);
        let Ok(facts) =
            RouteFacts::observe(&programs, |from, specifier| self.resolve(from, specifier))
        else {
            return Vec::new();
        };
        facts
            .named_routes()
            .iter()
            .map(|route| ProjectRoute {
                name: route.name.clone(),
                path: (route.declarations == 1)
                    .then(|| route.path.clone())
                    .flatten(),
            })
            .collect()
    }

    fn resolve(&self, from: usize, specifier: &str) -> Option<usize> {
        if !(specifier.starts_with("./") || specifier.starts_with("../")) {
            return None;
        }
        let base = Path::new(self.entries.get(from)?.key.as_str()).parent()?;
        let joined = normalize(&base.join(specifier));
        if let Some(index) = self.by_key.get(joined.as_str()) {
            return Some(*index);
        }
        for extension in RESOLVE_EXTENSIONS {
            let mut candidate = joined.clone();
            candidate.push_str(extension);
            if let Some(index) = self.by_key.get(candidate.as_str()) {
                return Some(*index);
            }
        }
        RESOLVE_EXTENSIONS.iter().find_map(|extension| {
            let mut candidate = joined.clone();
            candidate.push_str("/index");
            candidate.push_str(extension);
            self.by_key.get(candidate.as_str()).copied()
        })
    }
}

/// Every buffer and arena outlives its lazy original Programs. No shared or
/// process-global cache is created, and unrequested modules are never parsed.
struct NativePrograms<'a> {
    sources: &'a ModuleSources,
    arena: &'a Allocator,
    syntax: Vec<OnceCell<Option<Box<AuthoredProgram<'a>>>>>,
}

impl<'a> NativePrograms<'a> {
    fn new(sources: &'a ModuleSources, arena: &'a Allocator) -> Self {
        Self {
            sources,
            arena,
            syntax: (0..sources.entries.len())
                .map(|_| OnceCell::new())
                .collect(),
        }
    }
}

impl Programs for NativePrograms<'_> {
    fn module_count(&self) -> usize {
        self.sources.entries.len()
    }

    fn module(&self, module: usize) -> Option<Module<'_>> {
        let source = self.sources.entries.get(module)?;
        Some(Module::new(
            &source.path,
            SourceRoot::new(&source.source).ok()?,
            source.profile,
        ))
    }

    fn syntax(&self, module: usize) -> Option<ModuleSyntax<'_>> {
        let sources = self.sources;
        let arena = self.arena;
        let source = sources.entries.get(module)?;
        let syntax = self
            .syntax
            .get(module)?
            .get_or_init(|| {
                let root = SourceRoot::new(&source.source).ok()?;
                Some(Box::new(AuthoredProgram::parse(
                    arena,
                    root.whole_block(),
                    source.profile,
                )))
            })
            .as_ref()?;
        Some(ModuleSyntax::new(module, &source.path, syntax))
    }
}

/// Match the original project artifact's platform path component semantics.
fn normalize(path: &Path) -> String {
    let mut parts: Vec<PathBuf> = Vec::new();
    let mut prefix = String::default();
    for component in path.components() {
        match component {
            Component::Prefix(value) => prefix.push_str(&value.as_os_str().to_string_lossy()),
            Component::RootDir => prefix.push('/'),
            Component::CurDir => {}
            Component::ParentDir => {
                if parts.pop().is_none() {
                    parts.push(PathBuf::from(".."));
                }
            }
            Component::Normal(value) => parts.push(PathBuf::from(value)),
        }
    }
    let mut key = prefix;
    for (index, part) in parts.iter().enumerate() {
        if index > 0 {
            key.push('/');
        }
        key.push_str(&part.to_string_lossy());
    }
    key
}

#[cfg(test)]
mod tests;
