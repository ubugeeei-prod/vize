//! Exact pre-sharing policy and walk from 65a280aca968; no shared adapter calls.

use vize_linter_rule::context::LintContext;
use vize_linter_rule::diagnostic::LintDiagnostic;
use vize_shared_lib::{String, config::RestrictedNames};

mod rule;
mod template_walk;
pub(super) use rule::NoRestrictedStaticAttribute;

fn listed(options: &RestrictedNames) -> Vec<String> {
    options
        .names()
        .into_iter()
        .filter(|name| !name.is_empty())
        .collect()
}

fn hits(names: &[String], name: &str) -> bool {
    names.iter().any(|candidate| candidate == name)
}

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
