//! Script binding seeds and one all-variant unused conclusion.

use crate::linter::PendingLintResult;
use crate::linter::config::Linter;
use crate::rules::facts::{NoUnusedSetupBindings, v_for_source_reads};
use vize_linter_rule::context::LintContext;

use vize_compiler_sfc::SfcDescriptor;
use vize_semantic::{Croquis, Drawer, DrawerOptions};
use vize_shared_lib::Allocator;

pub(super) fn script_summary(
    linter: &Linter,
    filename: &str,
    descriptor: &SfcDescriptor<'_>,
    scripts: &vize_linter_rule::script_parses::SfcScripts<'_>,
) -> Croquis {
    let unused = linter.has_unused_bindings_demand();
    let allocator = Allocator::default();
    // An Art file can also own an ordinary template. Its reads participate in
    // the same physical-script conclusion rather than producing an early one.
    let parsed = descriptor
        .template
        .as_ref()
        .filter(|_| unused)
        .map(|template| {
            let mut l2 = vize_linter_rule::markup::LintInput::lower(&allocator, &template.content);
            l2.build_compatibility_view();
            l2
        });
    let admitted = parsed
        .as_ref()
        .filter(|l2| !Linter::has_fatal_l1_template_parse_errors(l2));
    let mut summary = vize_linter_rule::descriptor_analysis::analyze_descriptor_for_lint(
        scripts,
        admitted,
        linter.macro_type_resolution(filename),
        vize_linter_rule::descriptor_analysis::ReadDemand {
            unused,
            template_reads: false,
        },
        false,
    );
    if let Some(l2) = admitted {
        let reads = l2
            .lint_template()
            .with_compatibility_root(v_for_source_reads);
        summary.unused_bindings.retain(|name| !reads.contains(name));
    }
    if unused {
        for block in &descriptor.custom_blocks {
            if block.block_type.as_ref() != "art" {
                continue;
            }
            let (root, _errors) = vize_parser::parse(&allocator, &block.content);
            let reads = vize_linter_rule::markup::art::variant_play_reads(&root);
            summary.unused_bindings.retain(|name| !reads.contains(name));
        }
    }
    summary
}

pub(super) fn variant(
    l2: &vize_linter_rule::markup::LintInput<'_>,
    script: &Croquis,
    unused: bool,
) -> Croquis {
    // Copy only the existing script value map and candidate provenance. Each
    // original variant still builds fresh template scopes and template facts;
    // no sibling template scope or mutable script-summary state is shared.
    let mut seed = Croquis::new();
    seed.bindings = script.bindings.clone();
    seed.binding_spans = script.binding_spans.clone();
    if unused {
        seed.unused_bindings = script.unused_bindings.clone();
    }
    let mut drawer = Drawer::with_summary(DrawerOptions::for_lint(), seed, true);
    if unused {
        drawer = drawer.with_unused_bindings();
    }
    drawer.draw_lint_template(l2.lint_template());
    let mut analysis = drawer.finish();
    if unused {
        let reads = l2
            .lint_template()
            .with_compatibility_root(v_for_source_reads);
        analysis
            .unused_bindings
            .retain(|name| !reads.contains(name));
    }
    analysis
}

pub(super) fn report_unused<'a>(
    linter: &'a Linter,
    filename: &'a str,
    descriptor: &'a SfcDescriptor<'a>,
    summary: &'a Croquis,
) -> PendingLintResult {
    let allocator = Allocator::default();
    let mut ctx = LintContext::with_locale(
        &allocator,
        descriptor.source.as_ref(),
        filename,
        linter.locale,
    );
    ctx.set_rule_config(
        linter.enabled_rules.as_ref(),
        &linter.disabled_rules,
        &linter.severity_overrides,
    );
    ctx.set_help_level(linter.help_level);
    ctx.set_no_inline_config(linter.no_inline_config);
    ctx.set_type_sources(linter.run_type_sources());
    ctx.set_sfc_descriptor(descriptor);
    ctx.set_analysis(summary);
    NoUnusedSetupBindings::report(&mut ctx, None);
    PendingLintResult {
        filename: filename.into(),
        error_count: ctx.error_count(),
        warning_count: ctx.warning_count(),
        diagnostics: ctx.into_entries(),
    }
}
