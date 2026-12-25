use super::{OPTIONS, RULE, finish, pair, policies};
use crate::linter::LintResult;
use vize_compiler_jsx::{
    JsxLang, lower_source_with_lint_syntax, lower_source_with_lint_syntax_for_vdom,
};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{L2Markup, MarkupContext, MarkupDocument};
use vize_shared_lib::Allocator;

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
fn unqualified_l2_and_public_direct_document_hooks_cannot_claim_original_listener_policy() {
    let source = "const A = () => <button onClickCapture={h}/>;";
    let arena = Allocator::new();
    let output = vize_compiler_jsx::lower_source(&arena, arena.as_oxc(), source, JsxLang::Tsx);
    assert!(output.diagnostics.is_empty());
    let markup = L2Markup::from_projected_root(output.roots[0].l2.as_ref().unwrap());
    let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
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
        for (native, output) in [
            (
                false,
                lower_source_with_lint_syntax(&arena, arena.as_oxc(), source, JsxLang::Tsx),
            ),
            (
                true,
                lower_source_with_lint_syntax_for_vdom(
                    &arena,
                    arena.as_oxc(),
                    source,
                    JsxLang::Tsx,
                ),
            ),
        ] {
            let root = output.roots().next().unwrap();
            let projected = root.lowered().l2.as_ref().unwrap();
            assert_eq!(projected.native, native, "{source}");
            let qualified = L2Markup::from_syntax_root(root).unwrap();
            let expected = original.lint_jsx(source, "Owned.tsx", JsxLang::Tsx);
            assert_eq!(expected.warning_count, 1, "{source}");
            assert_eq!(expected.error_count, 0, "{source}");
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
        assert_eq!(
            format!("{result:?}"),
            format!(
                "{:?}",
                LintResult {
                    filename: "Noop.tsx".into(),
                    diagnostics: vec![],
                    error_count: 0,
                    warning_count: 0,
                }
            )
        );
    }
    let empty = crate::rules::vue::configured::NoRestrictedVOn::default();
    assert!(vize_linter_rule::rule::Rule::as_markup_rule(&empty).is_none());
    assert!(!vize_linter_rule::markup::MarkupRule::requires_original_listener_syntax(&empty));
}

#[test]
fn a_generic_actual_tsrx_artifact_cannot_claim_the_private_listener_owner() {
    let source = "export function Page() @{\n<button onClickCapture={handle}/>\n}\n";
    let arena = Allocator::new();
    let module = vize_ir_l1::markup::tsrx::parse(&arena, source);
    let lowered = vize_ir_l2::lang::tsrx::lower(&arena, &module).unwrap();
    let region = lowered.regions().first().unwrap();
    let raw = L2Markup::from_artifact(region.artifact());
    assert_eq!(
        format!("{:?}", pair().0.lint_markup(source, "Raw.tsrx", &raw)),
        format!("{:?}", refusal("Raw.tsrx"))
    );
}

#[test]
fn normal_surface_custody_refuses_foreign_source_before_visiting_any_listener() {
    let source = "<button @click.capture='handler'/>";
    let arena = Allocator::new();
    let lowered = vize_linter_rule::markup::LintInput::lower(&arena, source);
    let qualified = lowered.markup();
    let (actual, original) = pair();
    assert_eq!(
        format!("{:?}", actual.lint_markup(source, "Normal.vue", &qualified)),
        format!("{:?}", original.lint_template(source, "Normal.vue"))
    );
    let (rule, _) = policies(OPTIONS);
    let rule = rule.as_markup_rule().unwrap();
    let document = MarkupDocument::from_l2(&qualified, TemplateSyntax::Vue);
    for foreign in [source.to_owned(), source.replace("handler", "different")] {
        assert!(!core::ptr::eq(source, foreign.as_str()));
        assert_eq!(
            format!(
                "{:?}",
                actual.lint_markup(&foreign, "Foreign.vue", &qualified)
            ),
            format!("{:?}", refusal("Foreign.vue"))
        );
        for direct_hook in [false, true] {
            let mut ctx = LintContext::new(&arena, &foreign, "Foreign.vue");
            let mut markup = MarkupContext::new(&mut ctx, &document);
            if direct_hook {
                rule.enter_document(&mut markup, &document);
            } else {
                document.visit_with(rule, &mut markup);
            }
            assert_eq!(
                format!("{:?}", finish(ctx, "Foreign.vue")),
                format!("{:?}", refusal("Foreign.vue"))
            );
        }
    }
}

#[test]
fn a_foreign_surface_cannot_supply_listener_facts_for_an_original_artifact() {
    let source = "<button @click.capture='handler'/>";
    let arena = Allocator::new();
    let original = vize_linter_rule::markup::LintInput::lower(&arena, source);
    let (rule, _) = policies(OPTIONS);
    let rule = rule.as_markup_rule().unwrap();
    for foreign in [source.to_owned(), source.replace("handler", "different")] {
        let foreign = vize_linter_rule::markup::LintInput::lower(&arena, &foreign);
        assert!(!core::ptr::eq(
            original.surface().source,
            foreign.surface().source
        ));
        let mismatched = L2Markup::from_lowered(original.lowered(), foreign.surface());
        assert_eq!(
            format!(
                "{:?}",
                pair().0.lint_markup(source, "Foreign.vue", &mismatched)
            ),
            format!("{:?}", refusal("Foreign.vue"))
        );
        let document = MarkupDocument::from_l2(&mismatched, TemplateSyntax::Vue);
        for direct_hook in [false, true] {
            let mut ctx = LintContext::new(&arena, source, "Foreign.vue");
            let mut markup = MarkupContext::new(&mut ctx, &document);
            if direct_hook {
                rule.enter_document(&mut markup, &document);
            } else {
                document.visit_with(rule, &mut markup);
            }
            assert_eq!(
                format!("{:?}", finish(ctx, "Foreign.vue")),
                format!("{:?}", refusal("Foreign.vue"))
            );
        }
    }
}

#[test]
fn a_shared_listener_policy_does_not_claim_an_unprovided_native_callback() {
    let source = "<button @click.capture='handler'/>";
    let arena = Allocator::new();
    let (actual, _) = pair();
    let expected = vize_linter_rule::native::template::NativeTemplateLintRefusal::UnprovidedRule {
        rule: RULE.into(),
    };
    for result in [
        actual.lint_native_template(source, "Listeners.vue"),
        actual.lint_native_template_with_allocator(&arena, source, "Listeners.vue"),
    ] {
        assert_eq!(
            format!("{:?}", result.unwrap_err()),
            format!("{expected:?}")
        );
    }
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
