//! Suppression uses explicit emission origin, including identical public packets.

use super::{ScriptSuppression, SfcSuppression};
use crate::context::CallbackSite;
use crate::{context::LintContext, diagnostic::LintDiagnostic};
use vize_compiler_sfc::{SfcParseOptions, parse_sfc};
use vize_shared_lib::Allocator;

fn diagnostic(start: u32) -> LintDiagnostic {
    LintDiagnostic::error("test/shared", "identical public payload", start, start + 1)
}

#[test]
fn script_filter_keeps_only_the_explicit_emission_with_an_identical_payload() {
    let source = "/* eslint-disable */\nconst value = 1;\n";
    let start = source.find("const").unwrap() as u32;
    let arena = Allocator::new();
    let mut context = LintContext::new(&arena, source, "Operational.ts");
    context.report_operational(diagnostic(start));
    let mut entries = context.into_entries();
    entries.append_rules(vec![diagnostic(start)]);
    let suppression = ScriptSuppression::scan(source, "Operational.ts").unwrap();
    suppression.apply(&mut entries, false, |_| true);
    assert_eq!(entries.len(), 1);
    assert_eq!(
        format!("{entries:?}"),
        format!("{:?}", vec![diagnostic(start)])
    );
}

#[test]
fn an_operational_report_does_not_mark_a_script_disable_as_used() {
    let source = "/* eslint-disable */\nconst value = 1;\n";
    let start = source.find("const").unwrap() as u32;
    let arena = Allocator::new();
    let mut context = LintContext::new(&arena, source, "Operational.ts");
    context.report_operational(diagnostic(start));
    let mut entries = context.into_entries();
    ScriptSuppression::scan(source, "Operational.ts")
        .unwrap()
        .apply(&mut entries, true, |_| true);
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0].message, diagnostic(start).message);
    assert_eq!(entries[1].rule_name, "vue/comment-directive");
}

#[test]
fn sfc_filter_keeps_explicit_origin_and_accounts_only_for_the_rule_twin() {
    let source = "<!-- eslint-disable -->\n<template>\n<div/>\n</template>";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let start = source.find("<div").unwrap() as u32;
    let arena = Allocator::new();
    let mut context = LintContext::new(&arena, source, "Operational.vue");
    context.report_operational(diagnostic(start));
    let original = context.into_entries();
    for ordinary_twin in [false, true] {
        let mut entries = original.clone();
        if ordinary_twin {
            entries.append_rules(vec![diagnostic(start)]);
        }
        let suppression = SfcSuppression::new(&descriptor).unwrap();
        assert_eq!(suppression.retain(&mut entries), ordinary_twin);
        assert_eq!(entries.len(), 1);
        assert_eq!(
            suppression.append_unused(&mut entries, |_| true),
            !ordinary_twin
        );
        assert_eq!(entries.len(), if ordinary_twin { 1 } else { 2 });
        assert_eq!(
            format!("{:?}", entries[0]),
            format!("{:?}", diagnostic(start))
        );
    }
}

#[test]
fn actual_callback_order_moves_explicit_origin_with_the_original_emission() {
    let arena = Allocator::new();
    let mut context = LintContext::new(&arena, "<div/><p/>", "Order.vue");
    context.enable_callback_order();
    context.record_callback_site(CallbackSite::Element(0));
    context.set_callback_rule(1);
    context.report_operational(LintDiagnostic::error("test/shared", "operational", 0, 0));
    context.record_callback_site(CallbackSite::Element(6));
    context.set_callback_rule(0);
    context.report_directive(LintDiagnostic::error("test/shared", "second visit", 0, 0));
    context.replay_callback_site(CallbackSite::Element(0));
    context.set_callback_rule(0);
    context.report_directive(LintDiagnostic::error("test/shared", "first visit", 0, 0));
    let mut entries = context.into_entries();
    assert_eq!(
        entries
            .iter()
            .map(|row| row.message.as_str())
            .collect::<Vec<_>>(),
        ["first visit", "operational", "second visit"]
    );
    entries.retain_rules(|_| false);
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].message, "operational");
}

#[test]
fn template_local_pragma_is_not_reinterpreted_as_a_late_sfc_region() {
    let source = "<template>\n<!-- eslint-disable -->\n<div/>\n</template>";
    let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
    let template = descriptor.template.as_ref().unwrap();
    let arena = Allocator::new();
    let parsed = crate::markup::LintInput::lower(&arena, &template.content);
    let mut early = LintContext::new(&arena, &template.content, "Local.vue");
    crate::context::TemplateCommentDirectives::new(parsed.surface()).prescan(&mut early);
    early.report(diagnostic(template.content.find("<div").unwrap() as u32));
    assert!(
        early.diagnostics().is_empty(),
        "the template owner still honors its local pragma"
    );

    // A producer deliberately bypassing the early template owner must not
    // turn that local pragma into a new full-SFC region at the late boundary.
    let mut late: crate::diagnostic::DiagnosticBatch =
        vec![diagnostic(source.find("<div").unwrap() as u32)].into();
    let suppression = SfcSuppression::new(&descriptor).unwrap();
    assert!(!suppression.retain(&mut late));
    assert_eq!(late.len(), 1);
    assert!(!suppression.append_unused(&mut late, |_| true));
}
