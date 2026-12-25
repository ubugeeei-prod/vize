//! Actual parse-frame identity and lazy-storage controls. No runtime execution.

use super::{RootCompatibility, RootFrame, RootKey};
use crate::lower::BabelLoweringOptions;
use crate::native_calls::NativeRoots;
use crate::syntax::RootProjection;
use crate::{JsxCompatMode, JsxOutputMode, Lowerer, SpanMapper};
use oxc_ast::ast::Program;
use oxc_parser::Parser;
use oxc_semantic::{Scoping, SemanticBuilder};
use vize_ir_l1_to_l2::framework::vue::jsx::{
    JsxRoot, ModuleVisitor, PrologueIssue, RootContext, walk_module,
};
use vize_shared_lib::Allocator;

fn inspect(source: &str, check: impl FnOnce(&Program<'_>, &RootFrame<'_, '_, '_>, Scoping)) {
    let parse = oxc_allocator::Allocator::default();
    let parsed = Parser::new(&parse, source, oxc_span::SourceType::jsx()).parse();
    assert!(parsed.diagnostics.is_empty(), "{:?}", parsed.diagnostics);
    assert!(!parsed.panicked);
    let semantic = SemanticBuilder::new().build(&parsed.program);
    assert!(
        semantic.diagnostics.is_empty(),
        "{:?}",
        semantic.diagnostics
    );
    let scopes = semantic.semantic.into_scoping();
    let frame = RootFrame::new(&parsed.program, source);
    check(&parsed.program, &frame, scopes);
}

#[derive(Default)]
struct Keys(std::vec::Vec<RootKey>);

impl<'x> ModuleVisitor<'x> for Keys {
    fn prologue_issue(&mut self, _: PrologueIssue<'x>) {}

    fn root(&mut self, root: JsxRoot<'_, 'x>, _: RootContext<'x>) {
        self.0.push(RootKey::of(root));
    }
}

#[test]
fn ordinary_or_shallow_unsupported_callbacks_never_construct_index_or_envelope_storage() {
    for source in [
        "const App = () => <ul>{rows.map(function(value) { return <i>{value}</i>; })}</ul>;",
        "const App = () => <ul>{rows.map(value => <i>{value}</i>)}</ul>;",
        "const App = () => <Comp>{rows.map(function(value) { return <i>{value}</i>; })}</Comp>;",
        "const App = () => <Comp>{rows.map(function(value) { return <i title={false && this}/>; })}</Comp>;",
        "const App = () => <template>{rows.map(function(value) { return <i title={false && this}/>; })}</template>;",
        "const App = () => <>{rows.map(function(value) { return <i title={false && this}/>; })}</>;",
    ] {
        inspect(source, |program, frame, scopes| {
            let arena = Allocator::new();
            let mapper = SpanMapper::new(source);
            let mut lowerer = Lowerer::with_compat(
                &arena,
                &mapper,
                JsxCompatMode::Native,
                BabelLoweringOptions {
                    vdom_lane: true,
                    retain_classic_map_callbacks: true,
                    ..Default::default()
                },
                Some(scopes),
            );
            NativeRoots::configure(&mut lowerer, frame);
            assert!(frame.index.borrow().is_none());
            assert!(
                !lowerer.call_root_is_supported(),
                "missing key is not admission"
            );
            assert!(frame.index.borrow().is_none());
            lowerer.collect_boolean_bindings(program);
            let roots = crate::finder::lower_program_roots::<NativeRoots>(
                program,
                &mut lowerer,
                JsxOutputMode::Vdom,
            );
            assert_eq!(roots.len(), 1);
            assert!(
                frame.index.borrow().is_none(),
                "no compatibility storage allocated"
            );
            let (_, _, envelopes) = lowerer.into_compile_parts();
            assert!(envelopes.0.is_none(), "no call-envelope storage allocated");
        });
    }
}

#[test]
fn one_original_program_index_keeps_later_roots_and_rejects_foreign_identity_and_source() {
    let source = "const Safe = () => <ul>{rows.map(function(value) { return <i title={false && this}/>; })}</ul>; const Unsafe = () => <main>{rows.map(function(value) { return <i title={false && this}/>; })}<Comp/></main>;";
    inspect(source, |program, frame, _| {
        let mut keys = Keys::default();
        walk_module(program, &mut keys);
        let [safe, unsupported] = keys.0.as_slice() else {
            panic!("two actual roots");
        };
        let foreign_source = vize_shared_lib::String::from(source);
        assert!(!std::ptr::eq(source, foreign_source.as_str()));
        assert!(!frame.supports(foreign_source.as_str(), *safe));
        assert!(frame.index.borrow().is_none());
        assert!(frame.supports(source, *safe));
        assert!(!frame.supports(source, *unsupported));
        let capacity = frame.index.borrow().as_ref().unwrap().capacity();
        assert_eq!(frame.index.borrow().as_ref().unwrap().len(), 2);

        // Same source bytes, spans and shape do not identify the same Program.
        let foreign_parse = oxc_allocator::Allocator::default();
        let foreign = Parser::new(&foreign_parse, source, oxc_span::SourceType::jsx()).parse();
        assert!(foreign.diagnostics.is_empty());
        let mut foreign_keys = Keys::default();
        walk_module(&foreign.program, &mut foreign_keys);
        let foreign_safe = *foreign_keys.0.first().unwrap();
        assert!(foreign_safe != *safe);
        assert!(!frame.supports(source, foreign_safe));
        assert!(frame.supports(source, *safe));
        assert_eq!(frame.index.borrow().as_ref().unwrap().len(), 2);
        assert_eq!(frame.index.borrow().as_ref().unwrap().capacity(), capacity);
    });
}
