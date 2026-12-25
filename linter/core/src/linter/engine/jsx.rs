//! JSX/TSX markup dispatch (Davinci P4-7b).
//!
//! Markup rules run over the P2-16 L2 projection of each render root through
//! the input-neutral markup entry (`markup.rs`). Rules with no markup entry
//! point still walk the lowered Relief root.

use super::markup::finish_markup;
use crate::linter::config::Linter;
use crate::linter::pending::PendingLintResult;
use crate::visitor::LintVisitor;
use vize_ast::RootNode;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_linter_rule::lint_result::LintResult;
use vize_shared_lib::dialect::VueDialect;
use vize_shared_lib::{Allocator, ToCompactString, profile};

impl Linter {
    /// Script rules on the JSX program, the same registry `<script>` uses.
    ///
    /// Script producers leave inline directives to their owner, so the JSX
    /// owner applies them here for both `lint_jsx` and `prepare_jsx`. Markup
    /// contexts keep their own directive handling, so unused accounting is
    /// not repeated here.
    pub(super) fn lint_jsx_script(
        &self,
        source: &str,
        filename: &str,
        result: &mut PendingLintResult,
    ) {
        let mut script = LintResult {
            filename: filename.to_compact_string(),
            diagnostics: Vec::new(),
            error_count: 0,
            warning_count: 0,
        };
        super::super::script_rules::append_jsx_script_rules_for_source(
            self,
            source,
            0,
            &mut script,
        );
        if script.diagnostics.is_empty() {
            return;
        }
        let mut script: PendingLintResult = script.into();
        if !self.no_inline_config
            && let Some(suppression) =
                vize_linter_rule::context::ScriptSuppression::scan(source, filename)
        {
            suppression.apply(&mut script.diagnostics, false, |_| true);
            script.recount();
        }
        result.append_rules(script.into_public());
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
            .filter(|diagnostic| {
                matches!(
                    diagnostic.severity,
                    vize_linter_rule::diagnostic::Severity::Error
                )
            })
            .count();
        result.warning_count = result.diagnostics.len() - result.error_count;
    }

    pub(super) fn jsx_diagnostics_lint_result(
        filename: &str,
        diagnostics: &[vize_compiler_jsx::JsxDiagnostic],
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
