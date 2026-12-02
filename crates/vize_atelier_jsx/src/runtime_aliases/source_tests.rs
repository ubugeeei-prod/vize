use super::source::AliasLowerOutput;
use super::tests::CANDIDATES;
use crate::lower_source_with_alias_candidates;
use crate::{JsxLang, LowerOutput, LoweringOptions, lower::BabelLoweringOptions};
use vize_l0::{Allocator, String, cstr};

fn options(native: bool) -> LoweringOptions<'static> {
    LoweringOptions {
        babel: BabelLoweringOptions {
            vdom_lane: native,
            ..BabelLoweringOptions::default()
        },
        ..LoweringOptions::default()
    }
}

fn lower<'a>(arena: &'a Allocator, source: &'a str, native: bool) -> AliasLowerOutput<'a> {
    lower_source_with_alias_candidates(
        arena,
        arena.as_oxc(),
        source,
        JsxLang::Tsx,
        options(native),
        CANDIDATES,
    )
}

fn complete(output: &LowerOutput<'_>) -> String {
    let roots: Vec<_> = output
        .roots
        .iter()
        .map(|root| {
            cstr!(
                "{:?}",
                (
                    &root.root,
                    &root.l2,
                    root.vdom_value_children,
                    root.mode,
                    &root.component_name,
                    &root.component_setup,
                    &root.scoped_css,
                    &root.scoped_style_exprs,
                )
            )
        })
        .collect();
    cstr!(
        "{roots:?} {:?} {:?} {:?}",
        output.diagnostics,
        output.analysis.bindings,
        output.analysis.semantic_snapshot()
    )
}

#[test]
fn source_factory_uses_original_decoded_nested_and_unresolved_scope_names() {
    let arena = Allocator::default();
    let source = r#"
        const \u005fcreateVNode = "authored";
        function nested(_resolveComponent) {
            return function _Fragment() { return \u005fisVNode; };
        }
        const App = () => <div title="_createVNode">authored value</div>;
    "#;
    let result = lower(&arena, source, true);
    assert_eq!(result.output.roots.len(), 1);
    assert!(
        result
            .output
            .roots
            .first()
            .unwrap()
            .l2
            .as_ref()
            .unwrap()
            .native
    );
    assert_eq!(result.aliases.lookup("createVNode"), Some("_createVNode$1"));
    assert_eq!(
        result.aliases.lookup("resolveComponent"),
        Some("_resolveComponent$1")
    );
    assert_eq!(result.aliases.lookup("Fragment"), Some("_Fragment$1"));
    assert_eq!(result.aliases.lookup("isVNode"), Some("_isVNode$1"));
    let ordinary = crate::lower_source_with_options(
        &arena,
        arena.as_oxc(),
        source,
        JsxLang::Tsx,
        options(true),
    );
    assert_eq!(complete(&result.output), complete(&ordinary.0));
    assert_eq!(result.custom_element_spans, ordinary.1);
}

#[test]
fn requested_facts_are_lazy_for_noncanonical_or_absent_render_roots() {
    let arena = Allocator::default();
    const VAPOR: &str =
        "const _createVNode = 1; function App() { 'use vue:vapor'; return <div/>; }";
    const NO_ROOTS: &str = "const _createVNode = 1;";
    for (source, native) in [
        ("const _createVNode = 1; const App = () => <div/>;", false),
        (VAPOR, false),
        (VAPOR, true),
        (NO_ROOTS, false),
        (NO_ROOTS, true),
    ] {
        let output = lower(&arena, source, native);
        assert!(output.aliases.is_empty());
        assert_eq!(output.aliases.overrides.capacity(), 0);
    }
    let source = "const _createVNode = 1; const App = () => <div/>;";
    let result = lower_source_with_alias_candidates(
        &arena,
        arena.as_oxc(),
        source,
        JsxLang::Tsx,
        options(true),
        &[],
    );
    assert!(result.aliases.is_empty());
    assert_eq!(result.aliases.overrides.capacity(), 0);
}

#[test]
fn facts_outlive_the_parse_arena_and_leave_properties_strings_and_values_unchanged() {
    let arena = Allocator::default();
    let source = r#"
        const App = () => <div title="_createVNode" data={{ _resolveComponent: "_Fragment", _isVNode: 1 }}>_isVNode</div>;
    "#;
    let result = {
        let parser = oxc_allocator::Allocator::default();
        lower_source_with_alias_candidates(
            &arena,
            &parser,
            source,
            JsxLang::Tsx,
            options(true),
            CANDIDATES,
        )
    };
    assert!(result.aliases.is_empty());
    let ordinary = crate::lower_source_with_options(
        &arena,
        arena.as_oxc(),
        source,
        JsxLang::Tsx,
        options(true),
    );
    assert_eq!(complete(&result.output), complete(&ordinary.0));
    assert_eq!(result.custom_element_spans, ordinary.1);
    let source = "const _createVNode = 'keep'; const App = () => <div/>;";
    let colliding = {
        let parser = oxc_allocator::Allocator::default();
        lower_source_with_alias_candidates(
            &arena,
            &parser,
            source,
            JsxLang::Tsx,
            options(true),
            CANDIDATES,
        )
    };
    assert_eq!(
        colliding.aliases.lookup("createVNode"),
        Some("_createVNode$1")
    );
    assert_eq!(colliding.output.roots.len(), 1);
}
