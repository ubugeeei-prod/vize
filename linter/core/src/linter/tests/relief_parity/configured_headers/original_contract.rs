//! Independent pre-sharing packets, including the public Relief hook contract.

use super::{JSX, TEMPLATES, original};
use crate::linter::LintResult;
use crate::rules::vue::configured::NoRestrictedStaticAttribute;
use vize_ast::{PropNode, TemplateChildNode};
use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::markup::{MarkupContext, MarkupDocument};
use vize_linter_rule::rule::Rule;
use vize_shared_lib::{Allocator, config::ConfigLintRuleOptions};

const RULE: &str = "vue/no-restricted-static-attribute";

pub(super) fn policies(names: &[&str]) -> (Box<dyn Rule>, Box<dyn Rule>) {
    let parsed: ConfigLintRuleOptions = serde_json::from_value(serde_json::json!({
        "vue/no-restricted-static-attribute": names
    }))
    .unwrap();
    let options = parsed.configured_vue();
    let options = options.no_restricted_static_attribute.as_ref().unwrap();
    (
        Box::new(NoRestrictedStaticAttribute::from_options(options)),
        Box::new(original::NoRestrictedStaticAttribute::from_options(
            &serde_json::from_value(serde_json::json!(names)).unwrap(),
        )),
    )
}

fn finish(ctx: LintContext<'_>, filename: &str) -> LintResult {
    LintResult {
        filename: filename.into(),
        error_count: ctx.error_count(),
        warning_count: ctx.warning_count(),
        diagnostics: ctx.into_diagnostics(),
    }
}

#[test]
fn exact_original_static_policy_keeps_the_whole_existing_template_sfc_and_jsx_corpus() {
    let (actual, baseline) = policies(&[
        "legacy",
        ":legacy",
        "v-bind:legacy",
        "v-pre",
        "other:legacy",
    ]);
    let actual = super::super::linter(actual);
    let baseline = super::super::linter(baseline);
    for source in TEMPLATES {
        assert_eq!(
            format!("{:?}", actual.lint_template(source, "Frozen.vue")),
            format!("{:?}", baseline.lint_template(source, "Frozen.vue")),
            "{source}"
        );
        let source = format!(
            "<script setup>const note='日本語😀'</script>\r\n<template>{source}</template>"
        );
        assert_eq!(
            format!("{:?}", actual.lint_sfc(&source, "Frozen.vue")),
            format!("{:?}", baseline.lint_sfc(&source, "Frozen.vue")),
            "{source}"
        );
    }
    for lang in [
        vize_compiler_jsx::JsxLang::Jsx,
        vize_compiler_jsx::JsxLang::Tsx,
    ] {
        for source in JSX {
            assert_eq!(
                format!("{:?}", actual.lint_jsx(source, "Frozen.tsx", lang)),
                format!("{:?}", baseline.lint_jsx(source, "Frozen.tsx", lang)),
                "{source}"
            );
        }
    }
    for (source, lang, filename) in super::super::jsx_corpus() {
        assert_eq!(
            format!("{:?}", actual.lint_jsx(&source, filename, lang)),
            format!("{:?}", baseline.lint_jsx(&source, filename, lang)),
            "{filename}: {source}"
        );
    }
}

#[test]
fn a_canonicalized_relief_name_preserves_matching_message_and_original_name_or_attribute_extent() {
    let source = "<div className='x'></div>";
    let arena = Allocator::new();
    let (mut root, errors) = vize_parser::Parser::new(&arena, source).parse();
    assert!(errors.is_empty());
    let TemplateChildNode::Element(element) = &mut root.children[0] else {
        panic!("element");
    };
    let PropNode::Attribute(attribute) = &mut element.props[0] else {
        panic!("attribute");
    };
    attribute.name = "class";
    let original_name_loc = attribute.name_loc.clone();
    for missing_name_range in [false, true] {
        let TemplateChildNode::Element(element) = &mut root.children[0] else {
            panic!("element");
        };
        let PropNode::Attribute(attribute) = &mut element.props[0] else {
            panic!("attribute");
        };
        attribute.name_loc = if missing_name_range {
            Default::default()
        } else {
            original_name_loc.clone()
        };
        for (name, warning) in [("class", true), ("className", false)] {
            let expected = LintResult {
                filename: "Alias.vue".into(),
                diagnostics: if warning {
                    vec![LintDiagnostic::warn(
                        RULE,
                        "Using `class` is not allowed.",
                        5,
                        if missing_name_range { 18 } else { 14 },
                    )]
                } else {
                    vec![]
                },
                error_count: 0,
                warning_count: usize::from(warning),
            };
            let (actual, baseline) = policies(&[name]);
            for rule in [actual, baseline] {
                let mut context = LintContext::new(&arena, source, "Alias.vue");
                rule.run_on_template(&mut context, &root);
                assert_eq!(
                    format!("{:?}", finish(context, "Alias.vue")),
                    format!("{expected:?}")
                );
            }
        }
    }
}

#[test]
fn projected_namespace_names_keep_their_complete_original_spelling() {
    let source = "const View = () => <div other:legacy='x'/>;";
    let arena = Allocator::new();
    let output = vize_compiler_jsx::lower_source_with_lint_syntax(
        &arena,
        arena.as_oxc(),
        source,
        vize_compiler_jsx::JsxLang::Tsx,
    );
    assert!(output.diagnostics().is_empty());
    let markup =
        vize_linter_rule::markup::L2Markup::from_syntax_root(output.roots().next().unwrap())
            .unwrap();
    let document = MarkupDocument::from_l2(&markup, TemplateSyntax::Vue);
    let (actual, baseline) = policies(&["other:legacy"]);
    let mut context = LintContext::new(&arena, source, "Namespace.tsx");
    document.visit_with(
        actual.as_markup_rule().unwrap(),
        &mut MarkupContext::new(&mut context, &document),
    );
    let expected = super::super::linter(baseline).lint_jsx(
        source,
        "Namespace.tsx",
        vize_compiler_jsx::JsxLang::Tsx,
    );
    assert_eq!(
        format!("{:?}", finish(context, "Namespace.tsx")),
        format!("{expected:?}")
    );
    assert_eq!(expected.warning_count, 1);
}
