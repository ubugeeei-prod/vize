//! Independent original configured rules and their original depth walk.

use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_shared_lib::String;

mod max_depth;
mod restricted_html;
mod template_walk;

pub(super) use max_depth::MaxTemplateDepth;
pub(super) use restricted_html::NoRestrictedHtmlElements;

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
