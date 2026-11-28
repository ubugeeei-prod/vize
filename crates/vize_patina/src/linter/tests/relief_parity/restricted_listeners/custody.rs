use super::{OPTIONS, RULE, finish, pair, policies};
use crate::context::LintContext;
use crate::diagnostic::LintDiagnostic;
use crate::ir::TemplateSyntax;
use crate::linter::LintResult;
use crate::markup::{L2Markup, MarkupContext, MarkupDocument};
use vize_atelier_jsx::{
    JsxLang, lower_source_with_lint_syntax, lower_source_with_lint_syntax_for_vdom,
};
use vize_l0::Allocator;

fn refusal(filename: &str) -> LintResult {
    LintResult {
        filename: filename.into(),
        diagnostics: vec![LintDiagnostic::error(
            "parser/jsx",
            "Original listener syntax is unavailable for selected lint rules; use the source lint entry point.",
            0,
            0,
        )],
        error_count: 1,
        warning_count: 0,
    }
}

#[test]
fn raw_oxc_and_public_direct_document_hooks_cannot_claim_original_listener_policy() {
    let source = "const A = () => <button onClickCapture={h}/>;";
    let arena = Allocator::new();
    let parsed = vize_atelier_jsx::parse_module(arena.as_oxc(), source, JsxLang::Tsx);
    assert!(parsed.diagnostics.is_empty());
    let document = MarkupDocument::from_jsx(&parsed.program, TemplateSyntax::Vue, 0);
    let (actual, _) = policies(OPTIONS);
    let rule = actual.as_markup_rule().unwrap();
    for direct_hook in [false, true] {
        let mut ctx = LintContext::new(&arena, source, "Raw.tsx");
        let mut markup = MarkupContext::new(&mut ctx, &document);
        if direct_hook {
            rule.enter_document(&mut markup, &document);
        } else {
            document.visit_with(rule, &mut markup);
        }
        assert_eq!(
            format!("{:?}", finish(ctx, "Raw.tsx")),
            format!("{:?}", refusal("Raw.tsx"))
        );
    }
}

#[test]
fn actual_projected_and_native_factories_keep_original_packets_and_foreign_sources_refuse() {
    for source in [
        "const A = () => <button onClickCapture={h}/>;",
        "const A = () => <Comp onInputPassiveCapture={h}/>;",
        "const A = () => <Comp v-slots={{ head: () => <button onClickCapture={h}/> }}/>;",
    ] {
        let arena = Allocator::new();
        let (actual, original) = pair();
        for output in [
            lower_source_with_lint_syntax(&arena, arena.as_oxc(), source, JsxLang::Tsx),
            lower_source_with_lint_syntax_for_vdom(&arena, arena.as_oxc(), source, JsxLang::Tsx),
        ] {
            let root = output.roots().next().unwrap();
            let projected = root.lowered().l2.as_ref().unwrap();
            let qualified = L2Markup::from_syntax_root(root).unwrap();
            let expected = original.lint_jsx(source, "Owned.tsx", JsxLang::Tsx);
            assert!(expected.warning_count > 0, "{source}");
            assert_eq!(
                format!("{:?}", actual.lint_markup(source, "Owned.tsx", &qualified)),
                format!("{expected:?}"),
            );
            let raw = L2Markup::from_projected_root(projected);
            assert_eq!(
                format!("{:?}", actual.lint_markup(source, "Raw.tsx", &raw)),
                format!("{:?}", refusal("Raw.tsx")),
            );
            for foreign in [source.to_owned(), source.replace("button", "Button")] {
                assert!(!core::ptr::eq(source, foreign.as_str()));
                assert_eq!(
                    format!(
                        "{:?}",
                        actual.lint_markup(&foreign, "Foreign.tsx", &qualified)
                    ),
                    format!("{:?}", refusal("Foreign.tsx")),
                );
            }
        }
    }
}

#[test]
fn disabled_and_empty_listener_policies_keep_raw_views_as_noops_without_minting_custody() {
    let source = "const A = () => <button onClickCapture={h}/>;";
    let arena = Allocator::new();
    let output = lower_source_with_lint_syntax(&arena, arena.as_oxc(), source, JsxLang::Tsx);
    let root = output.roots().next().unwrap();
    let raw = L2Markup::from_projected_root(root.lowered().l2.as_ref().unwrap());
    let (actual, _) = pair();
    for configured in [
        actual.with_enabled_rules(Some(vec![])),
        pair().0.with_disabled_rules(vec![RULE.into()]),
        super::linter(policies(r#"{"vue/no-restricted-v-on":[]}"#).0),
    ] {
        let result = configured.lint_markup(source, "Noop.tsx", &raw);
        assert!(result.diagnostics.is_empty());
        assert_eq!((result.error_count, result.warning_count), (0, 0));
    }
    let empty = crate::rules::vue::configured::NoRestrictedVOn::default();
    assert!(crate::rule::Rule::as_markup_rule(&empty).is_none());
    assert!(!crate::markup::MarkupRule::requires_original_listener_syntax(&empty));
}

#[test]
fn refused_conditional_projection_retains_the_explicit_original_tree_fallback() {
    let source =
        "const A = () => <div>{ok ? <><button onClickCapture={h}/><span/></> : <span/>}</div>;";
    let arena = Allocator::new();
    for output in [
        lower_source_with_lint_syntax(&arena, arena.as_oxc(), source, JsxLang::Tsx),
        lower_source_with_lint_syntax_for_vdom(&arena, arena.as_oxc(), source, JsxLang::Tsx),
    ] {
        let root = output.roots().next().unwrap();
        assert!(root.lowered().l2.is_err());
        assert!(L2Markup::from_syntax_root(root).is_none());
    }
    let (actual, original) = pair();
    assert_eq!(
        format!(
            "{:?}",
            actual.lint_jsx(source, "Fallback.tsx", JsxLang::Tsx)
        ),
        format!(
            "{:?}",
            original.lint_jsx(source, "Fallback.tsx", JsxLang::Tsx)
        ),
    );
}
