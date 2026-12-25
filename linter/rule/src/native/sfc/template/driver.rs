//! One original SFC traversal under the template callbacks of one configured linter.

use super::{NativeSfcTemplateLintContext, NativeSfcTemplateOwner, NativeSfcTemplateRule};
use crate::diagnostic::Severity;
use crate::lint_result::LintResult;
use crate::native::NativeLintPolicy;
use crate::native::sfc::NativeSfcLintRefusal as Refusal;
use crate::native::template::{NativeTemplateAttributeProfile, NativeTemplateTextProfile};
use vize_shared_lib::Allocator;

/// Run `callbacks`, the enabled template rules in their order, over the
/// original SFC.
pub fn lint<'a>(
    policy: NativeLintPolicy<'_>,
    callbacks: &[NativeSfcTemplateCallback<'_>],
    allocator: &'a Allocator,
    source: &'a str,
    filename: &str,
) -> Result<LintResult, Refusal> {
    let attributes = callbacks
        .iter()
        .map(|entry| entry.rule.attribute_profile())
        .reduce(NativeTemplateAttributeProfile::intersect)
        .unwrap_or_default();
    let text = callbacks
        .iter()
        .map(|entry| entry.rule.text_profile())
        .reduce(NativeTemplateTextProfile::intersect)
        .unwrap_or_default();
    let owner = NativeSfcTemplateOwner::parse_in(allocator, source)?;
    let mut context = NativeSfcTemplateLintContext::new(policy, &owner, filename);
    for entry in callbacks {
        context.current_rule = entry.name;
        context.default_severity = entry.severity;
        entry
            .rule
            .run_on_template(&mut context, &owner)
            .map_err(Refusal::Template)?;
    }
    crate::native::admission::children_with_text_profile(
        owner.template().component(),
        owner.template().children(),
        attributes,
        text,
        &mut |element| {
            for entry in callbacks {
                context.current_rule = entry.name;
                context.default_severity = entry.severity;
                entry.rule.run_on_element(&mut context, element)?;
            }
            Ok(())
        },
    )
    .map_err(Refusal::Template)?;
    Ok(context.finish())
}

/// An enabled template rule instance and what its findings report.
pub struct NativeSfcTemplateCallback<'o> {
    /// Name of the rule.
    pub name: &'static str,
    /// The configured instance.
    pub rule: &'o dyn NativeSfcTemplateRule,
    /// Severity without an override.
    pub severity: Severity,
}
