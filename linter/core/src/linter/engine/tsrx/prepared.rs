//! Read retained canonical regions before another consumer takes them.
use super::{sort_and_dedupe_regions, syntax, unsupported};
use crate::linter::{LintResult, Linter, pending::PendingLintResult};
use vize_ir_l1_to_l2::lower::tsrx::{PreparedTsrx, RegionLowering};
use vize_linter_rule::diagnostic::{DiagnosticBatch, Severity};
use vize_shared_lib::ToCompactString;

impl Linter {
    /// Run this linter's configured TSRX markup rules over an existing lowering.
    /// The source and arena are taken from the producer that owns the regions.
    pub fn lint_prepared_tsrx(&self, prepared: &PreparedTsrx<'_>, filename: &str) -> LintResult {
        let module = prepared.module();
        let mut diagnostics: DiagnosticBatch = module
            .diagnostics()
            .iter()
            .map(syntax)
            .collect::<Vec<_>>()
            .into();
        match prepared.regions() {
            RegionLowering::Syntax => {}
            RegionLowering::Refused(issues) => {
                diagnostics.append_rules(issues.iter().map(unsupported).collect());
            }
            RegionLowering::Ready(artifacts) => {
                self.append_tsrx_regions(prepared.arena(), filename, artifacts, &mut diagnostics);
            }
        }
        // The original rule contract keeps the first report on equal nested-region sites.
        sort_and_dedupe_regions(&mut diagnostics);
        let error_count = diagnostics
            .iter()
            .filter(|d| d.severity == Severity::Error)
            .count();
        self.apply_diagnostic_policy(
            PendingLintResult {
                filename: filename.to_compact_string(),
                warning_count: diagnostics.len() - error_count,
                error_count,
                diagnostics,
            }
            .into_public(),
        )
    }
}
