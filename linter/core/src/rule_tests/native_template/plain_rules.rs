//! Plain reporters preserve checked owner/name ranges and absent help.

use super::*;
use crate::Linter;
use crate::rules::vue::configured::{NoRestrictedHtmlElements, NoRestrictedStaticAttribute};
use vize_linter_rule::rule::Rule;

fn checked_element<'o, 'a>(root: &'o ComponentTagAnalysis<'a>) -> NativeTemplateElement<'o, 'a> {
    let element = root.children().next().unwrap().into_element().unwrap();
    let attributes = element
        .attributes()
        .map(|attribute| {
            let (checked, binding) = header::wide_binding(&element, attribute).unwrap();
            NativeTemplateAttribute::for_test(
                checked,
                binding,
                NativeTemplateAttributeProfile::Bindings,
            )
            .unwrap()
        })
        .collect();
    NativeTemplateElement::for_test(element, attributes)
}

#[test]
fn name_and_opening_reporters_keep_fixed_complete_packets_without_help_at_every_level() {
    let arena = Allocator::new();
    let source = "<div legacy='x'/>";
    let root =
        ComponentTagAnalysis::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
            .unwrap();
    let element = checked_element(&root);
    for help in [HelpLevel::Full, HelpLevel::Short, HelpLevel::None] {
        let configured = Linter::new()
            .with_help_level(help)
            .with_rule_severity_overrides(vec![("test/exact".into(), Severity::Error)]);
        let mut context = NativeTemplateLintContext::for_test(
            configured.native_lint_policy(),
            &root,
            "/元/Exact.vue",
        );
        context.set_rule("test/exact");
        context
            .warn_static_attribute_name(&element.attributes()[0], "name")
            .unwrap();
        context.warn_element_opening(&element, "opening").unwrap();
        let expected = LintResult {
            filename: "/元/Exact.vue".into(),
            diagnostics: vec![
                LintDiagnostic::error("test/exact", "name", 5, 11),
                LintDiagnostic::error("test/exact", "opening", 0, 17),
            ],
            error_count: 2,
            warning_count: 0,
        };
        assert_eq!(
            format!("{:?}", context.into_result()),
            format!("{expected:?}")
        );
    }
}

#[test]
fn equal_source_foreign_proofs_cannot_report_or_enter_the_actual_configured_callbacks() {
    let arena = Allocator::new();
    let source = "<div legacy='x'/>";
    let block = SourceRoot::new(source).unwrap().whole_block();
    let root = ComponentTagAnalysis::parse_in(&arena, block).unwrap();
    let foreign = ComponentTagAnalysis::parse_in(&arena, block).unwrap();
    assert!(core::ptr::eq(
        root.component().block().source(),
        foreign.component().block().source()
    ));
    assert!(!core::ptr::eq(root.component(), foreign.component()));
    let element = checked_element(&foreign);
    let configured = Linter::new();
    let mut context =
        NativeTemplateLintContext::for_test(configured.native_lint_policy(), &root, "Exact.vue");
    assert_eq!(
        context.warn_static_attribute_name(&element.attributes()[0], "foreign"),
        Err(NativeTemplateLintRefusal::SourceMismatch),
    );
    assert_eq!(
        context.warn_element_opening(&element, "foreign"),
        Err(NativeTemplateLintRefusal::SourceMismatch),
    );
    let rules: &[&dyn Rule] = &[
        &NoRestrictedStaticAttribute::default(),
        &NoRestrictedHtmlElements::default(),
    ];
    for rule in rules {
        context.set_rule(rule.meta().name);
        let callback = rule.as_native_template_rule().unwrap();
        assert_eq!(
            callback.run_on_template(&mut context, &foreign),
            Err(NativeTemplateLintRefusal::SourceMismatch)
        );
        assert_eq!(
            callback.run_on_element(&mut context, &element),
            Err(NativeTemplateLintRefusal::SourceMismatch)
        );
    }
    let result = context.into_result();
    assert!(result.diagnostics.is_empty());
    assert_eq!((result.error_count, result.warning_count), (0, 0));
}

#[test]
fn a_genuine_binding_cannot_stand_in_for_a_static_name_diagnostic() {
    let arena = Allocator::new();
    let source = "<div :legacy='value'/>";
    let root =
        ComponentTagAnalysis::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
            .unwrap();
    let element = checked_element(&root);
    let attribute = &element.attributes()[0];
    let configured = Linter::new();
    let mut context =
        NativeTemplateLintContext::for_test(configured.native_lint_policy(), &root, "Exact.vue");
    assert_eq!(
        context.warn_static_attribute_name(attribute, "wrong kind"),
        Err(NativeTemplateLintRefusal::UnsupportedAttribute {
            span: attribute.range()
        }),
    );
    assert!(context.into_result().diagnostics.is_empty());
}
