//! Real engine exits preserve explicit origin across synchronous and owned work.

use super::*;
use crate::registry::RuleRegistry;
use crate::{LintDiagnostic, Severity};
use vize_ast::RootNode;
use vize_linter_rule::rule::{Rule, RuleCategory, RuleMeta};

static META: RuleMeta = RuleMeta {
    name: "test/operational-origin",
    description: "Exercise the internal operational reporting seam",
    category: RuleCategory::Essential,
    fixable: false,
    default_severity: Severity::Error,
};

struct Refusal;
impl Rule for Refusal {
    fn meta(&self) -> &'static RuleMeta {
        &META
    }
    fn run_on_template<'a>(&self, ctx: &mut LintContext<'a>, _: &RootNode<'a>) {
        let at = ctx.source.find("<div").unwrap_or(0) as u32;
        let diagnostic = LintDiagnostic::error(META.name, "owned operational refusal", at, at + 1);
        ctx.report_operational(diagnostic.clone());
        // This public twin deliberately bypasses the early rule filter. Only
        // the late owning suppression may remove it; equal payload is no key.
        ctx.report_directive(diagnostic);
    }
}

fn configured() -> Linter {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(Refusal));
    registry.register(Box::new(
        crate::rules::opinionated::type_aware::NoFloatingPromises,
    ));
    Linter::with_registry(registry)
}

#[test]
fn whole_sfc_filter_preserves_the_refusal_and_its_original_public_shape() {
    let source = "<!-- eslint-disable -->\n<template>\n<div/>\n</template>";
    let result = configured().lint_sfc(source, "Operational.vue");
    assert_eq!((result.error_count, result.warning_count), (1, 0));
    let at = source.find("<div").unwrap() as u32;
    let expected = LintResult {
        filename: "Operational.vue".into(),
        diagnostics: vec![LintDiagnostic::error(
            META.name,
            "owned operational refusal",
            at,
            at + 1,
        )],
        error_count: 1,
        warning_count: 0,
    };
    assert_eq!(format!("{result:#?}"), format!("{expected:#?}"));
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn prepared_sfc_outlives_sources_and_keeps_origin_until_its_final_filter() {
    let linter = configured()
        .with_type_aware_lint(true)
        .with_corsa_path(Some(std::path::PathBuf::from(
            "/nonexistent-origin-test-runtime",
        )));
    let source = "<!-- eslint-disable -->\n<template>\n<div/>\n</template>";
    let prepared = {
        let owned = source.to_owned();
        linter.prepare_sfc(&owned, "Operational.vue")
    };
    // No query exists. A real checker must not be initialized for this control.
    let actual = Linter::lint_prepared_batch(vec![(&linter, prepared)]);
    assert_eq!(actual.len(), 1);
    let expected = linter.lint_sfc(source, "Operational.vue");
    assert_eq!(format!("{:#?}", actual[0]), format!("{expected:#?}"));
    assert_eq!((actual[0].error_count, actual[0].warning_count), (1, 0));
}

#[test]
fn pug_and_offset_mapping_move_payloads_without_discarding_their_origin() {
    let linter = configured();
    let source = "<template lang=\"pug\">\ndiv\n</template>";
    let Some(sfc::pug::PugRoute::View(view)) = linter.route_pug_sfc(source, "Mapped.vue") else {
        panic!("supported pug must own a mapped view");
    };
    let arena = Allocator::new();
    let mut ctx = LintContext::new(&arena, &view.view.source, "Mapped.vue");
    let at = view.view.source.find("<div").unwrap() as u32;
    ctx.report_operational(LintDiagnostic::error(
        META.name,
        "mapped refusal",
        at,
        at + 1,
    ));
    let mut result = PendingLintResult {
        filename: "Mapped.vue".into(),
        diagnostics: ctx.into_entries(),
        error_count: 1,
        warning_count: 0,
    };
    result = sfc::pug::map_pending_result(&view, result);
    let mapped = result.diagnostics[0].start;
    assert!(mapped >= source.find("div").unwrap() as u32);
    offset_pending_result(&mut result, 7);
    result.diagnostics.retain_rules(|_| false);
    assert_eq!(result.diagnostics.len(), 1);
    assert_eq!(result.diagnostics[0].start, mapped + 7);
    assert_eq!((result.error_count, result.warning_count), (1, 0));
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn prepared_plain_storage_keeps_origin_through_severity_and_script_suppression() {
    let source = "/* eslint-disable */\nexport {};";
    let linter = configured()
        .with_type_aware_lint(true)
        .with_rule_severity_overrides(vec![(
            "type/no-floating-promises".into(),
            Severity::Warning,
        )]);
    let arena = Allocator::new();
    let mut ctx = LintContext::new(&arena, source, "Owned.ts");
    let same = LintDiagnostic::error("type/no-floating-promises", "same packet", 0, 0);
    ctx.report_operational(same.clone());
    let mut result = PendingLintResult {
        filename: "Owned.ts".into(),
        diagnostics: ctx.into_entries(),
        error_count: 1,
        warning_count: 0,
    };
    result.append_rules(LintResult {
        filename: "Owned.ts".into(),
        diagnostics: vec![same.clone()],
        error_count: 1,
        warning_count: 0,
    });
    let plan = super::super::native_type_aware::plain_module::prepare_plain_module(
        &linter, source, "Owned.ts", result,
    );
    assert!(plan.virtual_content().is_none());
    let collected = plan.finish(&linter, None);
    assert_eq!((collected.error_count, collected.warning_count), (1, 1));
    let suppression =
        vize_linter_rule::context::ScriptSuppression::scan(source, "Owned.ts").unwrap();
    let public = linter.finish_script_result(Some(&suppression), collected);
    assert_eq!((public.error_count, public.warning_count), (1, 0));
    assert_eq!(
        format!("{:?}", public.diagnostics),
        format!("{:?}", vec![same])
    );
}

#[test]
fn musea_global_sort_moves_the_owned_origin_with_the_same_public_packet() {
    let linter = Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(vec!["musea/require-title".into()]));
    let source = "<art component=\"./Button.vue\"><variant name=\"One\"><div/></variant></art>";
    let arena = Allocator::new();
    let mut context = LintContext::new(&arena, source, "Button.art.vue");
    let same = LintDiagnostic::error(META.name, "existing final row", 200, 201);
    context.report_operational(same.clone());
    let mut tagged = PendingLintResult {
        filename: "Button.art.vue".into(),
        diagnostics: context.into_entries(),
        error_count: 1,
        warning_count: 0,
    };
    let mut plain: PendingLintResult = LintResult {
        filename: "Button.art.vue".into(),
        diagnostics: vec![same],
        error_count: 1,
        warning_count: 0,
    }
    .into();
    for result in [&mut tagged, &mut plain] {
        super::super::musea_rules::append_builtin_musea_diagnostics(
            &linter,
            source,
            "Button.art.vue",
            result,
        );
    }
    assert_eq!(format!("{tagged:#?}"), format!("{plain:#?}"));
    assert_eq!(tagged.diagnostics.len(), 2);
    assert_eq!(tagged.diagnostics[0].rule_name, "musea/require-title");
    tagged.diagnostics.retain_rules(|_| false);
    tagged.recount();
    assert_eq!(tagged.diagnostics.len(), 1);
    assert_eq!(tagged.diagnostics[0].start, 200);
    assert_eq!((tagged.error_count, tagged.warning_count), (1, 0));
}

#[test]
fn style_parse_dedupe_reads_the_owned_prefix_before_appending_ordinary_findings() {
    let source = "<template><div/></template>\n<style>.box { color: v-bind(theme +); }</style>";
    let descriptor = super::super::script_rules::parse_sfc_for_lint(source, "Style.vue").unwrap();
    let linter = Linter::new();
    let arena = Allocator::new();
    let mut baseline = sfc::empty_lint_result("Style.vue");
    linter.append_style_parse_diagnostics(&mut baseline, &arena, &descriptor.styles);
    assert_eq!(
        baseline.diagnostics.len(),
        1,
        "the real style expression must be rejected"
    );
    for duplicate in [true, false] {
        let mut prefix = baseline.diagnostics[0].clone();
        prefix.rule_name = META.name;
        prefix.message = "owned prefix".into();
        if !duplicate {
            prefix.start += 1;
            prefix.end += 1;
        }
        let mut ctx = LintContext::new(&arena, source, "Style.vue");
        ctx.report_operational(prefix.clone());
        let mut tagged = PendingLintResult {
            filename: "Style.vue".into(),
            diagnostics: ctx.into_entries(),
            error_count: 1,
            warning_count: 0,
        };
        let mut ordinary = LintResult {
            filename: "Style.vue".into(),
            diagnostics: vec![prefix.clone()],
            error_count: 1,
            warning_count: 0,
        };
        linter.append_style_parse_diagnostics(&mut ordinary, &arena, &descriptor.styles);
        linter.append_pending_style_parse_diagnostics(&mut tagged, &arena, &descriptor.styles);
        assert_eq!(tagged.diagnostics.len(), if duplicate { 1 } else { 2 });
        assert_eq!(format!("{tagged:#?}"), format!("{ordinary:#?}"));
        tagged.diagnostics.retain_rules(|_| false);
        tagged.recount();
        assert_eq!(tagged.diagnostics.len(), 1);
        assert_eq!(
            format!("{:?}", tagged.diagnostics[0]),
            format!("{prefix:?}")
        );
        assert_eq!((tagged.error_count, tagged.warning_count), (1, 0));
    }
}
