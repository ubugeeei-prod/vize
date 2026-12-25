//! `.tsrx` modules through the shared markup linter (#6858, #6848).
//!
//! The module parses once (L1) and lowers once (L2) into one sealed artifact
//! per markup region. Every region goes through the markup walk JSX/TSX render
//! roots share, in one arena for the module, and the results merge in source
//! order, one diagnostic per rule and range. Syntax errors and constructs the
//! lowering refuses are `parser/tsrx` diagnostics at their authored spans, so
//! no region is skipped silently. Host loops (`@for`) are list scopes: a `key`
//! clause keys their items, and their `@empty` region is content outside the
//! list.
//!
//! This is the one TSRX lint entry: `vize lint`, the Node API and the language
//! server all call [`Linter::lint_tsrx`].

use crate::linter::config::Linter;
use crate::linter::pending::PendingLintResult;
use crate::rules::vue::TsrxNoMultiSpaces;
use oxc_diagnostics::{OxcDiagnostic, Severity as OxcSeverity};
use vize_ir_l1::markup::tsrx;
use vize_ir_l2::lang::tsrx::{TsrxIssue, TsrxL2Templates, lower};
use vize_linter_rule::diagnostic::{DiagnosticBatch, LintDiagnostic, Severity};
use vize_linter_rule::lint_result::LintResult;
use vize_linter_rule::markup::{L2Markup, MarkupRules, RankedMarkupRule};
use vize_shared_lib::{Allocator, SmallVec, ToCompactString, cstr, profile};

/// The operational rule of TSRX parse and lowering diagnostics.
pub const TSRX_PARSE_RULE: &str = "parser/tsrx";

impl Linter {
    /// Lint every markup region of one `.tsrx` module with every enabled
    /// markup rule. Spans address `source`.
    pub fn lint_tsrx(&self, source: &str, filename: &str) -> LintResult {
        let allocator = Allocator::with_capacity((source.len() * 4).max(self.initial_capacity));
        let module = profile!("patina.tsrx.parse", tsrx::parse(&allocator, source));
        let mut diagnostics: DiagnosticBatch = module
            .diagnostics()
            .iter()
            .map(syntax)
            .collect::<Vec<_>>()
            .into();
        if module.is_clean() {
            match profile!("patina.tsrx.lower", lower(&allocator, &module)) {
                Err(issues) => diagnostics.append_rules(issues.iter().map(unsupported).collect()),
                Ok(artifacts) => {
                    self.append_tsrx_regions(&allocator, filename, &artifacts, &mut diagnostics);
                }
            }
        }
        // Keep one report per rule and range when original region walks overlap.
        sort_and_dedupe_regions(&mut diagnostics);
        let error_count = diagnostics
            .iter()
            .filter(|diagnostic| diagnostic.severity == Severity::Error)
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

    fn append_tsrx_regions(
        &self,
        allocator: &Allocator,
        filename: &str,
        artifacts: &TsrxL2Templates<'_>,
        diagnostics: &mut DiagnosticBatch,
    ) {
        let module = artifacts.module();
        let rules = self.registry.rules();
        let names = self.rule_names();
        // Only the registered built-in capability gets the TSRX expression view.
        // Keep namesakes, configured instances, rank and normal policy intact.
        let active = || {
            rules
                .iter()
                .zip(names.iter().copied())
                .enumerate()
                .filter(|(_, (_, name))| self.is_rule_enabled(name))
        };
        let spacing: SmallVec<[_; 1]> = active()
            .filter_map(|(rank, (rule, _))| {
                rule.as_tsrx_spacing_rule()
                    .map(|rule| (rank, TsrxNoMultiSpaces::new(rule, module.regions())))
            })
            .collect();
        let mut spacing = spacing.iter().peekable();
        let regional: SmallVec<[_; 96]> = active()
            .filter_map(|(rank, (rule, _))| {
                let rule = spacing
                    .next_if(|(spacing_rank, _)| *spacing_rank == rank)
                    .map(|(_, rule)| rule as &dyn vize_linter_rule::markup::MarkupRule)
                    .or_else(|| rule.as_markup_rule())?;
                Some(RankedMarkupRule::new(rank, rule))
            })
            .collect();
        for region in artifacts.regions() {
            let result = self.lint_markup_l2(
                allocator,
                module.program().source_text,
                filename,
                &L2Markup::from_tsrx_artifact(region.artifact()),
                None,
                MarkupRules::new(&regional),
            );
            diagnostics.append(result.diagnostics);
        }
    }
}

/// Keep the original stable first-rule report, while preserving each owned
/// operational emission even when another payload has the same rule and range.
fn sort_and_dedupe_regions(diagnostics: &mut DiagnosticBatch) {
    diagnostics.sort_by_key(|diagnostic| (diagnostic.start, diagnostic.end, diagnostic.rule_name));
    let mut previous_rule = None;
    diagnostics.retain_rules(|diagnostic| {
        let key = (diagnostic.start, diagnostic.end, diagnostic.rule_name);
        previous_rule.replace(key) != Some(key)
    });
}

#[cfg(test)]
mod origin_tests {
    use super::*;

    #[test]
    fn nested_region_dedupe_preserves_operational_identity_with_identical_payloads() {
        let diagnostic = LintDiagnostic::error("test/shared", "identical", 4, 8);
        let rows = vec![diagnostic; 4];
        let mut ordinary: DiagnosticBatch = rows.clone().into();
        sort_and_dedupe_regions(&mut ordinary);
        assert_eq!(ordinary.len(), 1);

        let mut tagged = DiagnosticBatch::from_emissions(rows, &[0, 2]);
        sort_and_dedupe_regions(&mut tagged);
        assert_eq!(tagged.len(), 3);
        let mut ordinary_predicate_calls = 0;
        tagged.retain_rules(|_| {
            ordinary_predicate_calls += 1;
            false
        });
        assert_eq!(ordinary_predicate_calls, 1);
        assert_eq!(tagged.len(), 2);
        assert!(tagged.iter().all(|diagnostic| {
            diagnostic.rule_name == "test/shared"
                && diagnostic.message == "identical"
                && diagnostic.start == 4
                && diagnostic.end == 8
        }));
    }
}

/// A host or grammar diagnostic, with its specification code when it has one.
fn syntax(diagnostic: &OxcDiagnostic) -> LintDiagnostic {
    let (start, end) = diagnostic.labels.iter().next().map_or((0, 0), |label| {
        (label.offset(), label.offset().saturating_add(label.len()))
    });
    let message = match (&diagnostic.code.scope, &diagnostic.code.number) {
        (Some(scope), Some(number)) => cstr!("{scope}{number}: {}", diagnostic.message),
        _ => diagnostic.message.to_compact_string(),
    };
    match diagnostic.severity {
        OxcSeverity::Error => LintDiagnostic::error(TSRX_PARSE_RULE, message, start, end),
        OxcSeverity::Warning | OxcSeverity::Advice => {
            LintDiagnostic::warn(TSRX_PARSE_RULE, message, start, end)
        }
    }
}

/// A construct the L2 lowering does not support yet: the module's markup is
/// not linted, and this says so where the construct is.
fn unsupported(issue: &TsrxIssue) -> LintDiagnostic {
    LintDiagnostic::error(
        TSRX_PARSE_RULE,
        cstr!(
            "{:?} is not supported in TSRX modules yet, so this module's markup is not linted",
            issue.kind
        ),
        issue.span.start,
        issue.span.end,
    )
}

#[cfg(test)]
mod tests;

#[cfg(feature = "retained-tsrx")]
mod prepared;
