//! One original SFC traversal under the setup callbacks of one configured linter.

use super::{
    NativeSfcLintContext, NativeSfcLintOwner, NativeSfcLintRefusal as Refusal, NativeSfcSetupRule,
};
use crate::diagnostic::Severity;
use crate::lint_result::LintResult;
use crate::native::NativeLintPolicy;
use vize_shared_lib::Allocator;

/// Run `callbacks`, the enabled setup rules in their order, over the original
/// SFC.
pub fn lint<'a>(
    policy: NativeLintPolicy<'_>,
    callbacks: Vec<NativeSfcSetupCallback<'_>>,
    allocator: &'a Allocator,
    source: &'a str,
    filename: &str,
) -> Result<LintResult, Refusal> {
    let owner = NativeSfcLintOwner::parse_in(allocator, source)?;
    let setup = owner.setup()?;
    let mut context = NativeSfcLintContext::new(policy, &owner, filename);
    for callback in callbacks {
        context.current_rule = callback.name;
        context.default_severity = callback.severity;
        callback.rule.run_on_setup(&mut context, &setup)?;
    }
    // Pending setup findings confer no parser-output/whole-template credit.
    // Reuse the same original child/header walk, with no element callbacks
    // and the unchanged strict StaticOnly profile. Any late error discards
    // the complete context, including earlier successful callback output.
    super::super::admission::children(
        owner.template().component(),
        owner.template().children(),
        super::super::template::NativeTemplateAttributeProfile::StaticOnly,
        &mut |_| Ok(()),
    )
    .map_err(Refusal::Template)?;
    Ok(context.finish())
}

/// An enabled setup rule instance and what its findings report.
pub struct NativeSfcSetupCallback<'o> {
    /// Name of the rule.
    pub name: &'static str,
    /// The configured instance.
    pub rule: &'o dyn NativeSfcSetupRule,
    /// Severity without an override.
    pub severity: Severity,
}
