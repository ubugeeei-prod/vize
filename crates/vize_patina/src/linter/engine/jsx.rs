//! JSX/TSX markup dispatch (Davinci P4-7b).
//!
//! Markup rules run over the P2-16 L2 projection of each render root through
//! the input-neutral markup entry (`markup.rs`). Rules with no markup entry
//! point still walk the lowered Relief root.

use super::jsx_lowering;
use super::markup::finish_markup;
use crate::diagnostic::LintDiagnostic;
use crate::linter::config::{LintResult, Linter};
use crate::linter::pending::PendingLintResult;
use crate::markup::{MarkupRules, RankedMarkupRule};
use crate::visitor::LintVisitor;
use vize_l0::dialect::VueDialect;
use vize_l0::{Allocator, ToCompactString, profile};
use vize_relief::RootNode;

impl Linter {
    /// Script rules on the JSX program, the same registry `<script>` uses.
    pub(super) fn lint_jsx_script(
        &self,
        source: &str,
        _filename: &str,
        result: &mut PendingLintResult,
    ) {
        result.append_rules_with(|ordinary| {
            super::super::script_rules::append_builtin_script_rules_for_source(
                self, source, 0, ordinary,
            );
        });
    }

    pub(super) fn jsx_ir_needs_analysis(&self) -> bool {
        self.has_active_semantic_template_rules()
    }

    /// Legacy rules (no markup entry point) over one lowered Relief root.
    ///
    /// JSX lowering emits no template comment nodes, so the root carries no
    /// template comment directives to replay.
    pub(super) fn lint_jsx_fallback_root(
        &self,
        allocator: &Allocator,
        source: &str,
        filename: &str,
        root: &RootNode<'_>,
        keep_mask: &[bool],
    ) -> PendingLintResult {
        let mut ctx = self.markup_context(allocator, source, filename);
        ctx.set_dialect(VueDialect::Vue);
        // The visitor zips rules with their names and reads the mask with
        // `get`, so unequal lengths cannot misalign or panic.
        let mut visitor = LintVisitor::with_rule_filter(
            &mut ctx,
            self.registry.rules(),
            self.rule_names(),
            self.registry.has_exit_element_rules(),
            keep_mask,
        );
        profile!("patina.jsx.fallback.visit", visitor.visit_root(root));
        finish_markup(filename, ctx)
    }

    /// Drop ordinary lowering diagnostics already reported by the parser.
    /// This runs before markup rules can emit operational entries.
    pub(super) fn dedupe_against(result: &mut LintResult, seen: &PendingLintResult) {
        if seen.diagnostics.is_empty() || result.diagnostics.is_empty() {
            return;
        }
        result.diagnostics.retain(|candidate| {
            !seen.diagnostics.iter().any(|existing| {
                existing.rule_name == candidate.rule_name
                    && existing.start == candidate.start
                    && existing.end == candidate.end
            })
        });
        result.error_count = result
            .diagnostics
            .iter()
            .filter(|diagnostic| matches!(diagnostic.severity, crate::diagnostic::Severity::Error))
            .count();
        result.warning_count = result.diagnostics.len() - result.error_count;
    }

    pub(super) fn jsx_diagnostics_lint_result(
        filename: &str,
        diagnostics: &[vize_atelier_jsx::JsxDiagnostic],
    ) -> LintResult {
        const JSX_PARSE_RULE: &str = "parser/jsx";
        let mut lint_diagnostics = Vec::with_capacity(diagnostics.len());
        let mut error_count = 0;
        let mut warning_count = 0;
        for diagnostic in diagnostics {
            let lint_diagnostic = if diagnostic.is_error() {
                error_count += 1;
                LintDiagnostic::error(
                    JSX_PARSE_RULE,
                    diagnostic.message.clone(),
                    diagnostic.start,
                    diagnostic.end,
                )
            } else {
                warning_count += 1;
                LintDiagnostic::warn(
                    JSX_PARSE_RULE,
                    diagnostic.message.clone(),
                    diagnostic.start,
                    diagnostic.end,
                )
            };
            lint_diagnostics.push(lint_diagnostic);
        }
        LintResult {
            filename: filename.to_compact_string(),
            diagnostics: lint_diagnostics,
            error_count,
            warning_count,
        }
    }
}

impl Linter {
    pub(super) fn lint_jsx_without_types(
        &self,
        source: &str,
        filename: &str,
        lang: vize_atelier_jsx::JsxLang,
    ) -> PendingLintResult {
        let capacity = (source.len() * 4).max(self.initial_capacity);
        let allocator = Allocator::with_capacity(capacity);

        // Keep the three existing rule partitions and parser-admission phases.
        // Only active original-syntax rules request the immutable source factory.
        let rules = self.registry.rules();
        let mut any_ir = false;
        let mut any_lowered_markup = false;
        let mut retain_syntax = false;
        // Each markup group runs as one shared walk per root, as in SFC.
        let mut ir_rules = Vec::new();
        let mut lowered_rules = Vec::new();
        let legacy_keep_mask: Vec<bool> = rules
            .iter()
            .zip(self.rule_names().iter().copied())
            .enumerate()
            .map(|(rank, (rule, name))| {
                let Some(markup) = rule.as_markup_rule() else {
                    return true;
                };
                let lowering = rule.jsx_needs_lowering();
                let ranked = self
                    .is_rule_enabled(name)
                    .then(|| RankedMarkupRule::new(rank, markup));
                if ranked
                    .as_ref()
                    .is_some_and(RankedMarkupRule::retains_original_jsx_template_phase)
                {
                    return true;
                }
                let (any, group) = if lowering {
                    (&mut any_lowered_markup, &mut lowered_rules)
                } else {
                    (&mut any_ir, &mut ir_rules)
                };
                *any = true;
                if let Some(ranked) = ranked {
                    retain_syntax |= ranked.requires_retained_jsx_syntax();
                    group.push(ranked);
                }
                false
            })
            .collect();
        let any_legacy = legacy_keep_mask.iter().any(|keep| *keep);
        let needs_l2 = any_ir || any_lowered_markup;

        let oxc_allocator = oxc_allocator::Allocator::default();
        let parsed = profile!(
            "patina.jsx.parse",
            vize_atelier_jsx::parse_module(&oxc_allocator, source, lang)
        );
        let mut result: PendingLintResult =
            Self::jsx_diagnostics_lint_result(filename, &parsed.diagnostics).into();

        if needs_l2 || any_legacy {
            let lowered = profile!(
                "patina.jsx.lower",
                jsx_lowering::lower(&allocator, &oxc_allocator, source, lang, retain_syntax)
            );
            let analysis = (any_ir && self.jsx_ir_needs_analysis()).then_some(lowered.analysis());
            // Lowering diagnostics are a superset of the parse. Merge them only
            // when this lane lowered before P4-7b (a list-shaped markup rule or
            // a legacy rule). An element-shaped rule now lowers only to build
            // the L2 view; its parse diagnostics stay the OXC set.
            if any_lowered_markup || any_legacy {
                let mut lower_diags =
                    Self::jsx_diagnostics_lint_result(filename, lowered.diagnostics());
                Self::dedupe_against(&mut lower_diags, &result);
                result = Self::merge_pending_results(result, lower_diags);
            }

            let ir_batch = std::cell::OnceCell::new();
            let lowered_batch = std::cell::OnceCell::new();
            for lowered_root in lowered.roots() {
                let markup = lowered_root.markup();
                for (rules, batch, analysis) in [
                    (&ir_rules, &ir_batch, analysis),
                    (&lowered_rules, &lowered_batch, None),
                ] {
                    if rules.is_empty() {
                        continue;
                    }
                    let rules = batch.get_or_init(|| MarkupRules::new(rules));
                    let markup_result = match &markup {
                        Some(markup) => self
                            .lint_markup_l2(&allocator, source, filename, markup, analysis, rules),
                        // The P2-16 projection refused this root (an unsupported
                        // element, a comment, a compound expression). Keep the
                        // lowered Relief document so the rule still runs.
                        None => self.lint_markup_root(
                            &allocator,
                            source,
                            filename,
                            &lowered_root.root,
                            analysis,
                            rules,
                        ),
                    };
                    result = Self::merge_pending_results(result, markup_result);
                }
                if any_legacy {
                    let legacy = self.lint_jsx_fallback_root(
                        &allocator,
                        source,
                        filename,
                        &lowered_root.root,
                        &legacy_keep_mask,
                    );
                    result = Self::merge_pending_results(result, legacy);
                }
            }
        }

        self.lint_jsx_script(source, filename, &mut result);
        result
    }
}
