//! Exact b9e07b64 listener policy/walk, independent of every shared adapter.

use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_shared_lib::String;

mod rule;
mod template_walk;
pub(super) use rule::NoRestrictedVOn;

fn report_template(
    ctx: &mut LintContext<'_>,
    rule: &'static str,
    findings: Vec<(String, u32, u32)>,
) {
    for (message, start, end) in findings {
        if end > start {
            ctx.report(LintDiagnostic::warn(rule, message, start, end));
        }
    }
}
