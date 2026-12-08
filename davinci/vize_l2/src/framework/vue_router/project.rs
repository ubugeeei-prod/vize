//! Request-local lexical scopes over authenticated original native owners.

use alloc::{boxed::Box, vec::Vec};
use core::cell::{Cell, OnceCell};

use super::script::Script;
use super::{Module, OwnerError, Programs};

pub(super) struct Project<'r, 'a> {
    pub modules: Vec<Module<'a>>,
    programs: &'a dyn Programs,
    scripts: Vec<OnceCell<Option<Box<Script<'a>>>>>,
    resolve: &'r dyn Fn(usize, &str) -> Option<usize>,
    pub error: Cell<Option<OwnerError>>,
}

impl<'r, 'a> Project<'r, 'a> {
    pub fn new(
        programs: &'a dyn Programs,
        modules: Vec<Module<'a>>,
        resolve: &'r dyn Fn(usize, &str) -> Option<usize>,
    ) -> Self {
        let scripts = (0..modules.len()).map(|_| OnceCell::new()).collect();
        Self {
            modules,
            programs,
            scripts,
            resolve,
            error: Cell::new(None),
        }
    }

    pub fn script(&self, module: usize) -> Option<&Script<'a>> {
        self.scripts
            .get(module)?
            .get_or_init(|| {
                let programs = self.programs;
                let Some(owner) = programs.syntax(module) else {
                    self.fail(OwnerError::MissingSyntax(module));
                    return None;
                };
                let input = self.modules.get(module)?;
                let block = owner.syntax.block();
                if owner.module != module
                    || owner.path != input.path
                    || block.start() != 0
                    || !core::ptr::eq(block.source(), input.source.source())
                    || !core::ptr::eq(block.root_source(), input.source.source())
                    || owner.syntax.source_type() != input.profile
                {
                    self.fail(OwnerError::SourceMismatch(module));
                    return None;
                }
                Script::new(owner.syntax).map(Box::new)
            })
            .as_ref()
            .map(Box::as_ref)
    }

    fn fail(&self, error: OwnerError) {
        if self.error.get().is_none() {
            self.error.set(Some(error));
        }
    }

    pub fn resolve(&self, from: usize, specifier: &str) -> Option<usize> {
        if !(specifier.starts_with("./") || specifier.starts_with("../")) {
            return None;
        }
        (self.resolve)(from, specifier).filter(|index| *index < self.modules.len())
    }
}
