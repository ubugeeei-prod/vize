use super::LintResult;
use vize_linter_rule::diagnostic::Severity;
use vize_shared_lib::{FxHashMap, String};

pub(crate) fn append_with_rule_overrides(
    result: &mut LintResult,
    mut diagnostics: Vec<vize_linter_rule::diagnostic::LintDiagnostic>,
    overrides: &FxHashMap<String, Severity>,
) {
    if diagnostics.is_empty() {
        return;
    }

    for diagnostic in &mut diagnostics {
        if let Some(severity) = overrides.get(diagnostic.rule_name) {
            diagnostic.severity = *severity;
        }
    }
    result.diagnostics.extend(diagnostics);
    recount(result);
}

pub(crate) fn apply_severity_overrides(
    result: &mut super::PendingLintResult,
    overrides: &FxHashMap<String, Severity>,
) {
    if overrides.is_empty() || result.diagnostics.is_empty() {
        return;
    }

    let mut changed = false;
    result.diagnostics.map_rules(|diagnostic| {
        if diagnostic.rule_name.starts_with("type/")
            && let Some(severity) = overrides.get(diagnostic.rule_name)
            && diagnostic.severity != *severity
        {
            diagnostic.severity = *severity;
            changed = true;
        }
    });
    if changed {
        result.recount();
    }
}

fn recount(result: &mut LintResult) {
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
}
