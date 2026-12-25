use super::programs::TestPrograms;
use oxc_span::SourceType;
use vize_ir_l1::embed::authored_program::AuthoredProgram;
use vize_ir_l2::framework::vue_router::{Module, ModuleSyntax, OwnerError, Programs, RouteFacts};
use vize_shared_lib::{Allocator, SourceRoot, String};

struct ForeignPrograms<'a> {
    module: Option<Module<'a>>,
    syntax: Option<ModuleSyntax<'a>>,
}

impl Programs for ForeignPrograms<'_> {
    fn module_count(&self) -> usize {
        1
    }
    fn module(&self, _: usize) -> Option<Module<'_>> {
        self.module
    }
    fn syntax(&self, _: usize) -> Option<ModuleSyntax<'_>> {
        self.syntax
    }
}

#[test]
fn foreign_id_path_profile_and_equal_bytes_from_another_source_are_refused() {
    let arena = Allocator::default();
    let source = String::new(
        "import {createRouter} from 'vue-router'; createRouter({routes:[{name:'r',path:'/'}]})",
    );
    let equal_bytes = source.clone();
    assert!(!core::ptr::eq(source.as_str(), equal_bytes.as_str()));
    let root = SourceRoot::new(&source).unwrap();
    let input = Module::new("router.ts", root, SourceType::ts());
    let original = AuthoredProgram::parse(&arena, root.whole_block(), SourceType::ts());
    let foreign = AuthoredProgram::parse(
        &arena,
        SourceRoot::new(&equal_bytes).unwrap().whole_block(),
        SourceType::ts(),
    );
    let wrong_profile = AuthoredProgram::parse(&arena, root.whole_block(), SourceType::mjs());
    let truncated = AuthoredProgram::parse(
        &arena,
        root.block(source.get(..10).unwrap(), 0).unwrap(),
        SourceType::ts(),
    );
    let embedded = AuthoredProgram::parse(
        &arena,
        root.block(source.get(7..).unwrap(), 7).unwrap(),
        SourceType::ts(),
    );
    for owner in [
        ModuleSyntax::new(1, "router.ts", &original),
        ModuleSyntax::new(0, "other/router.ts", &original),
        ModuleSyntax::new(0, "router.ts", &foreign),
        ModuleSyntax::new(0, "router.ts", &wrong_profile),
        ModuleSyntax::new(0, "router.ts", &truncated),
        ModuleSyntax::new(0, "router.ts", &embedded),
    ] {
        let programs = ForeignPrograms {
            module: Some(input),
            syntax: Some(owner),
        };
        assert!(matches!(
            RouteFacts::observe(&programs, |_, _| None),
            Err(OwnerError::SourceMismatch(0))
        ));
    }
    let programs = ForeignPrograms {
        module: Some(input),
        syntax: Some(ModuleSyntax::new(0, "router.ts", &original)),
    };
    let facts = RouteFacts::observe(&programs, |_, _| None).unwrap();
    assert_eq!(facts.named_routes()[0].name, "r");
}

#[test]
fn missing_native_metadata_or_a_demanded_owner_is_not_a_legacy_fallback() {
    let programs = ForeignPrograms {
        module: None,
        syntax: None,
    };
    assert!(matches!(
        RouteFacts::observe(&programs, |_, _| None),
        Err(OwnerError::MissingModule(0))
    ));
    let source = "// createRouter";
    let module = Module::new(
        "router.ts",
        SourceRoot::new(source).unwrap(),
        SourceType::ts(),
    );
    let programs = ForeignPrograms {
        module: Some(module),
        syntax: None,
    };
    assert!(matches!(
        RouteFacts::observe(&programs, |_, _| None),
        Err(OwnerError::MissingSyntax(0))
    ));
}

#[test]
fn repeated_imports_request_one_original_owner_and_unrelated_modules_request_none() {
    let arena = Allocator::default();
    let sources = [
        (
            "router.ts",
            "import {createRouter} from 'vue-router'; import routes from './routes'; createRouter({routes}); createRouter({routes});",
        ),
        ("routes.ts", "export default [{name:'r',path:'/'}]"),
        ("unrelated.ts", "const path = '/unrelated';"),
        ("broken.ts", "const path = ["),
    ];
    let programs = TestPrograms::new(&sources, &arena);
    let facts = RouteFacts::observe(&programs, |from, spec| {
        (from == 0 && spec == "./routes").then_some(1)
    })
    .unwrap();
    assert_eq!(facts.named_routes()[0].declarations, 2);
    assert_eq!(
        programs
            .requests
            .iter()
            .map(core::cell::Cell::get)
            .collect::<Vec<_>>(),
        [1, 1, 0, 0]
    );
}

#[test]
fn an_unrequested_project_needs_no_native_program_or_semantic_preparation() {
    let arena = Allocator::default();
    let sources = [
        ("path.ts", "const path = '/route';"),
        ("broken.ts", "const path = ["),
    ];
    let programs = TestPrograms::new(&sources, &arena);
    let facts = RouteFacts::observe(&programs, |_, _| None).unwrap();
    assert!(facts.named_routes().is_empty());
    assert!(facts.trees().is_empty());
    assert_eq!(
        programs
            .requests
            .iter()
            .map(core::cell::Cell::get)
            .collect::<Vec<_>>(),
        [0, 0]
    );
}
