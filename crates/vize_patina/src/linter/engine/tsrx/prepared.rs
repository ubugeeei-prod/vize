//! Read retained canonical regions before another consumer takes them.
use super::{sort_and_dedupe_regions, syntax, unsupported};
use crate::{
    diagnostic::{DiagnosticBatch, Severity},
    linter::{LintResult, Linter, pending::PendingLintResult},
    markup::{L2Markup, MarkupRules},
};
use vize_l0::ToCompactString;
use vize_l1_to_l2::lower::tsrx::{PreparedTsrx, RegionLowering};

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
                let rules = self.markup_rules(usize::MAX, |_, _| true);
                for region in artifacts.regions() {
                    let result = {
                        let markup = L2Markup::from_tsrx_artifact(region.artifact());
                        MarkupRules::with_rules(&rules, |rules| {
                            self.lint_markup_l2(
                                prepared.arena(),
                                module.program().source_text,
                                filename,
                                &markup,
                                None,
                                rules,
                            )
                        })
                    };
                    diagnostics.append(result.diagnostics);
                }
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
