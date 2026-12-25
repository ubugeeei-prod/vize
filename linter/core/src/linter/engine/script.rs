use vize_shared_lib::ToCompactString;

use crate::linter::PendingLintResult;
use crate::linter::config::Linter;
use vize_linter_rule::diagnostic::Severity;
use vize_linter_rule::lint_result::LintResult;

impl Linter {
    /// Lint a plain JavaScript/TypeScript module with script-level rules.
    pub fn lint_script(&self, source: &str, filename: &str) -> LintResult {
        let mut result = LintResult {
            filename: filename.to_compact_string(),
            diagnostics: Vec::new(),
            error_count: 0,
            warning_count: 0,
        };

        super::super::script_rules::append_module_script_rules_for_source(
            self,
            source,
            0,
            &mut result,
        );
        let mut result: PendingLintResult = result.into();
        #[cfg(not(target_arch = "wasm32"))]
        super::super::native_type_aware::plain_module::append_plain_module_type_diagnostics(
            self,
            source,
            filename,
            &mut result,
        );
        let suppression = (!self.no_inline_config)
            .then(|| vize_linter_rule::context::ScriptSuppression::scan(source, filename))
            .flatten();
        self.finish_script_result(suppression.as_ref(), result)
    }

    pub(super) fn finish_script_result(
        &self,
        suppression: Option<&vize_linter_rule::context::ScriptSuppression>,
        mut result: PendingLintResult,
    ) -> LintResult {
        if !self.no_inline_config
            && let Some(suppression) = suppression
        {
            suppression.apply(
                &mut result.diagnostics,
                self.can_report_unused_directives(),
                |rule| self.can_report_suppression_rule(rule),
            );
        }
        result.error_count = result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.severity == Severity::Error)
            .count();
        result.warning_count = result
            .diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.severity == Severity::Warning)
            .count();
        result
            .diagnostics
            .sort_unstable_by_key(|diagnostic| (diagnostic.start, diagnostic.end));
        self.apply_diagnostic_policy(result.into_public())
    }
}
