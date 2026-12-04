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

use crate::diagnostic::{DiagnosticBatch, LintDiagnostic, Severity};
use crate::linter::config::{LintResult, Linter};
use crate::linter::pending::PendingLintResult;
use crate::markup::{L2Markup, MarkupRules};
use oxc_diagnostics::{OxcDiagnostic, Severity as OxcSeverity};
use vize_l0::{Allocator, ToCompactString, cstr, profile};
use vize_l1::markup::tsrx;
use vize_l2::lang::tsrx::{TsrxIssue, lower};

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
                    let rules = self.markup_rules(usize::MAX, |_, _| true);
                    let batch = std::cell::OnceCell::new();
                    for region in artifacts.regions() {
                        let markup = L2Markup::from_tsrx_artifact(region.artifact());
                        let result = self.lint_markup_l2(
                            &allocator,
                            source,
                            filename,
                            &markup,
                            None,
                            batch.get_or_init(|| MarkupRules::new(&rules)),
                        );
                        diagnostics.append(result.diagnostics);
                    }
                }
            }
        }
        // A nested region's markup is also text of the enclosing region's
        // expression, so a rule can report it from both: keep one per rule
        // and range.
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
