//! Template execution and finalization share one directive context.

use super::{
    Allocator, Linter, PendingLintResult, TemplateAnalysis, TemplateRuleEnv, sfc, unused_directives,
};
use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::markup::LintInput;
use vize_semantic::{Croquis, Drawer};
use vize_shared_lib::{ToCompactString, profile};

pub(super) struct TemplateExecution<'a> {
    pub allocator: &'a Allocator,
    pub source: &'a str,
    pub filename: &'a str,
    pub root: &'a RootNode<'a>,
    pub l2: &'a LintInput<'a>,
    pub env: TemplateRuleEnv<'a>,
}

impl Linter {
    fn run_template_rules<'a>(
        &'a self,
        input: TemplateExecution<'a>,
        analysis: Option<&'a Croquis>,
        finish: impl FnOnce(&mut LintContext<'_>),
    ) -> PendingLintResult {
        let TemplateExecution {
            allocator,
            source,
            filename,
            root,
            l2,
            env,
        } = input;
        // Declared before the context so the facade's L2 header outlives it.
        let mut header = None;
        let mut ctx = LintContext::with_locale(allocator, source, filename, self.locale);
        ctx.enable_callback_order();
        ctx.set_rule_config(
            self.enabled_rules.as_ref(),
            &self.disabled_rules,
            &self.severity_overrides,
        );
        ctx.set_help_level(self.help_level);
        ctx.set_no_inline_config(self.no_inline_config);
        ctx.set_custom_elements(&self.custom_elements);
        ctx.set_type_sources(self.run_type_sources());
        ctx.set_dialect(env.dialect);
        ctx.set_document_kind(env.document_kind);
        ctx.set_petite_document(env.petite_document);
        ctx.art_script_analysis = env.art_script_analysis;
        if env.defer_exact_suppressions {
            ctx.defer_exact_suppressions();
        }
        if let Some(descriptor) = env.sfc_descriptor {
            ctx.set_sfc_template_descriptor(descriptor);
        }
        if let Some(scripts) = env.sfc_scripts {
            ctx.set_sfc_scripts(scripts);
        }
        ctx.set_template_surface(l2.surface());
        #[cfg(not(target_arch = "wasm32"))]
        let has_analysis = analysis.is_some();
        if let Some(analysis) = analysis {
            ctx.set_analysis(analysis);
        }
        #[cfg(not(target_arch = "wasm32"))]
        if has_analysis && super::super::native_type_aware::has_active_type_aware_rules(self) {
            ctx.set_analysis_excluded_rules(super::super::native_type_aware::TYPE_AWARE_RULES);
        }
        let rule_count = self.template_rule_count_for_source(
            source,
            env.sfc_descriptor
                .map(|descriptor| descriptor.source.as_ref()),
        );
        sfc::facade::dispatch_template_rules(
            self,
            &mut ctx,
            sfc::facade::Dispatch {
                root,
                l2,
                header: &mut header,
                analysis,
                rules: env.facade_rules,
                rule_count,
            },
        );
        ctx.clear_callback_site();
        finish(&mut ctx);
        if self.report_unused_disable_directives {
            unused_directives::report(self, &mut ctx);
        }

        let error_count = ctx.error_count();
        let warning_count = ctx.warning_count();
        let diagnostics = ctx.into_entries();

        PendingLintResult {
            filename: filename.to_compact_string(),
            diagnostics,
            error_count,
            warning_count,
        }
    }

    pub(super) fn lint_template_root<'a>(
        &self,
        input: TemplateExecution<'a>,
        analysis: TemplateAnalysis<'a>,
    ) -> PendingLintResult {
        self.lint_template_root_with_finish(input, analysis, |_| {})
    }

    /// Late template producers report before the same pragma state is finalized.
    pub(super) fn lint_template_root_with_finish<'a>(
        &self,
        input: TemplateExecution<'a>,
        analysis: TemplateAnalysis<'a>,
        finish: impl FnOnce(&mut LintContext<'_>),
    ) -> PendingLintResult {
        let owned_analysis;
        let analysis = match analysis {
            TemplateAnalysis::Disabled => None,
            TemplateAnalysis::Precomputed(analysis) => Some(analysis),
            _ if !self.has_active_semantic_template_rules() => None,
            TemplateAnalysis::Lazy => {
                owned_analysis = profile!("patina.template.croquis", {
                    let mut analyzer = Drawer::for_lint();
                    analyzer.draw_lint_template(input.l2.lint_template());
                    analyzer.finish()
                });
                Some(&owned_analysis)
            }
        };

        self.run_template_rules(input, analysis, finish)
    }
}
