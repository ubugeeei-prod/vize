use core::cell::{Cell, OnceCell};
use oxc_span::SourceType;
use vize_ir_l1::embed::authored_program::AuthoredProgram;
use vize_ir_l2::framework::vue_router::{Module, ModuleSyntax, Programs};
use vize_shared_lib::{Allocator, SourceRoot};

pub(super) struct TestPrograms<'a> {
    sources: &'a [(&'a str, &'a str)],
    arena: &'a Allocator,
    syntax: Vec<OnceCell<AuthoredProgram<'a>>>,
    pub requests: Vec<Cell<usize>>,
}

impl<'a> TestPrograms<'a> {
    pub fn new(sources: &'a [(&'a str, &'a str)], arena: &'a Allocator) -> Self {
        Self {
            sources,
            arena,
            syntax: sources.iter().map(|_| OnceCell::new()).collect(),
            requests: sources.iter().map(|_| Cell::new(0)).collect(),
        }
    }
}

impl Programs for TestPrograms<'_> {
    fn module_count(&self) -> usize {
        self.sources.len()
    }

    fn module(&self, module: usize) -> Option<Module<'_>> {
        let (path, source) = self.sources.get(module)?;
        Some(Module::new(
            path,
            SourceRoot::new(source).unwrap(),
            SourceType::from_path(path).unwrap(),
        ))
    }

    fn syntax(&self, module: usize) -> Option<ModuleSyntax<'_>> {
        let sources = self.sources;
        let arena = self.arena;
        let (path, source) = sources.get(module)?;
        let request = self.requests.get(module)?;
        request.set(request.get() + 1);
        let syntax = self.syntax.get(module)?.get_or_init(|| {
            AuthoredProgram::parse(
                arena,
                SourceRoot::new(source).unwrap().whole_block(),
                SourceType::from_path(path).unwrap(),
            )
        });
        Some(ModuleSyntax::new(module, path, syntax))
    }
}
