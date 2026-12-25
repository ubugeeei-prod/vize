//! The input-neutral markup entry: an L2 artifact, every markup rule in one
//! [`MarkupRules`] walk. JSX/TSX render roots and TSRX components share it.

use crate::linter::PendingLintResult;
use crate::linter::config::Linter;
use vize_ast::RootNode;
use vize_linter_rule::context::LintContext;
use vize_linter_rule::ir::TemplateSyntax;
use vize_linter_rule::lint_result::LintResult;
use vize_linter_rule::markup::{L2Markup, MarkupContext, MarkupDocument, MarkupRules};
use vize_semantic::Croquis;
use vize_shared_lib::{Allocator, ToCompactString, profile};

impl Linter {
    /// Lint one L2 markup artifact (a JSX/TSX render root, a TSRX component)
    /// with every enabled markup rule. Spans address `source`.
    pub fn lint_markup(&self, source: &str, filename: &str, markup: &L2Markup<'_>) -> LintResult {
        let capacity = (source.len() * 4).max(self.initial_capacity);
        let allocator = Allocator::with_capacity(capacity);
        let rules = self.markup_rules(usize::MAX, |_, _| true);
        let result = self.lint_markup_l2(
            &allocator,
            source,
            filename,
            markup,
            None,
            MarkupRules::new(&rules),
        );
        self.apply_diagnostic_policy(result.into_public())
    }

    /// One markup walk over an L2 artifact.
    pub(super) fn lint_markup_l2<'a>(
        &self,
        allocator: &'a Allocator,
        source: &'a str,
        filename: &'a str,
        markup: &'a L2Markup<'a>,
        analysis: Option<&'a Croquis>,
        rules: MarkupRules<'_>,
    ) -> PendingLintResult {
        let document = MarkupDocument::from_l2(markup, TemplateSyntax::Vue);
        self.lint_markup_document(allocator, source, filename, document, analysis, rules)
    }

    /// One markup walk over a lowered Relief root, when the L2 projection
    /// refused that root.
    pub(super) fn lint_markup_root<'a>(
        &self,
        allocator: &'a Allocator,
        source: &'a str,
        filename: &'a str,
        root: &'a RootNode<'a>,
        analysis: Option<&'a Croquis>,
        rules: MarkupRules<'_>,
    ) -> PendingLintResult {
        let document = MarkupDocument::new(root, TemplateSyntax::Vue);
        self.lint_markup_document(allocator, source, filename, document, analysis, rules)
    }

    fn lint_markup_document<'a>(
        &self,
        allocator: &'a Allocator,
        source: &'a str,
        filename: &'a str,
        mut document: MarkupDocument<'a>,
        analysis: Option<&'a Croquis>,
        rules: MarkupRules<'_>,
    ) -> PendingLintResult {
        let mut ctx = self.markup_context(allocator, source, filename);
        if let Some(analysis) = analysis {
            ctx.set_analysis(analysis);
            document = document.with_analysis(analysis);
        }
        profile!("patina.markup.dispatch", {
            let mut markup_ctx = MarkupContext::new(&mut ctx, &document);
            document.visit_with(&rules, &mut markup_ctx);
        });
        finish_markup(filename, ctx)
    }
}

impl Linter {
    pub(super) fn markup_context<'a>(
        &'a self,
        allocator: &'a Allocator,
        source: &'a str,
        filename: &'a str,
    ) -> LintContext<'a> {
        let mut ctx = LintContext::with_locale(allocator, source, filename, self.locale);
        ctx.set_rule_config(
            self.enabled_rules.as_ref(),
            &self.disabled_rules,
            &self.severity_overrides,
        );
        ctx.set_help_level(self.help_level);
        ctx.set_no_inline_config(self.no_inline_config);
        ctx.set_custom_elements(&self.custom_elements);
        ctx.set_type_sources(self.run_type_sources());
        ctx
    }
}

pub(super) fn finish_markup(filename: &str, ctx: LintContext<'_>) -> PendingLintResult {
    let error_count = ctx.error_count();
    let warning_count = ctx.warning_count();
    PendingLintResult {
        filename: filename.to_compact_string(),
        diagnostics: ctx.into_entries(),
        error_count,
        warning_count,
    }
}
