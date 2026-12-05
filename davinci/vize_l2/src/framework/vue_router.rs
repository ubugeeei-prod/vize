//! Vue Router facts requested from the host's original L1 module Programs.
//!
//! Metadata is borrowed up front; syntax and lexical scopes are requested only
//! for the original router/addRoute and followed-import demands. There is no
//! parser, filesystem access, global cache or legacy producer in this query.

mod collect;
mod extract;
pub mod path;
mod project;
mod script;

use alloc::vec::Vec;
use oxc_span::SourceType;
use vize_l0::{FxHashMap, SourceRoot, Span, String};
use vize_l1::embed::authored_program::AuthoredProgram;

pub use path::{RouteParam, parse_route_params};

/// The host's immutable metadata for one whole plain module.
#[derive(Clone, Copy)]
pub struct Module<'a> {
    path: &'a str,
    source: SourceRoot<'a>,
    profile: SourceType,
}

impl<'a> Module<'a> {
    #[must_use]
    pub const fn new(path: &'a str, source: SourceRoot<'a>, profile: SourceType) -> Self {
        Self {
            path,
            source,
            profile,
        }
    }

    #[must_use]
    pub const fn path(&self) -> &'a str {
        self.path
    }

    #[must_use]
    pub const fn source(&self) -> SourceRoot<'a> {
        self.source
    }
}

/// The actual native owner returned for one demanded module identity.
#[derive(Clone, Copy)]
pub struct ModuleSyntax<'a> {
    module: usize,
    path: &'a str,
    syntax: &'a AuthoredProgram<'a>,
}

impl<'a> ModuleSyntax<'a> {
    #[must_use]
    pub const fn new(module: usize, path: &'a str, syntax: &'a AuthoredProgram<'a>) -> Self {
        Self {
            module,
            path,
            syntax,
        }
    }
}

/// Request-lifetime native owners. Implementations keep original buffers and
/// initialize each L1 Program at most once; a syntax borrow cannot outlive them.
pub trait Programs {
    fn module_count(&self) -> usize;
    fn module(&self, module: usize) -> Option<Module<'_>>;
    fn syntax(&self, module: usize) -> Option<ModuleSyntax<'_>>;
}

/// A foreign/missing native owner is a contract refusal, not a parser error.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OwnerError {
    MissingModule(usize),
    MissingSyntax(usize),
    SourceMismatch(usize),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenReason {
    DynamicRoutes { module: usize, span: Span },
    DynamicRecord { module: usize, span: Span },
    AddRoute { module: usize, span: Span },
}

/// Source-ordered record facts needed by named-route consumers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RouteRecord {
    pub name: Option<String>,
    pub name_span: Span,
    pub path: Option<String>,
    pub module: usize,
    pub parent: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RouterTree {
    pub module: usize,
    pub span: Span,
    pub records: Vec<RouteRecord>,
    pub open: Vec<OpenReason>,
}

/// The first declaration and ambiguity count of one route name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NamedRoute {
    pub name: String,
    pub router: usize,
    pub record: usize,
    pub module: usize,
    pub name_span: Span,
    pub path: Option<String>,
    pub params: Option<Vec<RouteParam>>,
    pub declarations: u32,
}

/// Owned facts retaining the request's source/owner lifetime.
pub struct RouteFacts<'a> {
    _programs: &'a dyn Programs,
    modules: Vec<Module<'a>>,
    trees: Vec<RouterTree>,
    named: Vec<NamedRoute>,
}

impl<'a> RouteFacts<'a> {
    /// The resolver addresses only this host's supplied relative module set.
    pub fn observe(
        programs: &'a dyn Programs,
        resolve: impl Fn(usize, &str) -> Option<usize>,
    ) -> Result<Self, OwnerError> {
        let modules: Vec<_> = (0..programs.module_count())
            .map(|module| {
                programs
                    .module(module)
                    .ok_or(OwnerError::MissingModule(module))
            })
            .collect::<Result<_, _>>()?;
        let project = project::Project::new(programs, modules, &resolve);
        let trees = collect::trees(&project);
        if let Some(error) = project.error.get() {
            return Err(error);
        }
        let mut by_name: FxHashMap<String, NamedRoute> = FxHashMap::default();
        for (router, tree) in trees.iter().enumerate() {
            for (record, route) in tree.records.iter().enumerate() {
                let Some(name) = &route.name else { continue };
                by_name
                    .entry(name.clone())
                    .and_modify(|existing| existing.declarations += 1)
                    .or_insert_with(|| NamedRoute {
                        name: name.clone(),
                        router,
                        record,
                        module: route.module,
                        name_span: route.name_span,
                        path: route.path.clone(),
                        params: route.path.as_deref().map(parse_route_params),
                        declarations: 1,
                    });
            }
        }
        let mut named: Vec<_> = by_name.into_values().collect();
        named.sort_unstable_by(|left, right| left.name.cmp(&right.name));
        Ok(Self {
            _programs: programs,
            modules: project.modules,
            trees,
            named,
        })
    }

    #[must_use]
    pub fn modules(&self) -> &[Module<'a>] {
        &self.modules
    }

    #[must_use]
    pub fn trees(&self) -> &[RouterTree] {
        &self.trees
    }

    /// Names in the original fact table's ascending key order.
    #[must_use]
    pub fn named_routes(&self) -> &[NamedRoute] {
        &self.named
    }
}

#[cfg(test)]
mod tests;
