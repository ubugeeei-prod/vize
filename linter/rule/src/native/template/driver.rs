//! Once-parsed bare ownership under the callbacks of one configured registry.

use crate::lint_result::LintResult;
use crate::native::NativeLintPolicy;
use vize_ir_l1::markup::ComponentTagAnalysis;
use vize_shared_lib::{Allocator, SmallVec, SourceRoot};

use super::super::admission;

use super::{
    NativeTemplateAttributeProfile, NativeTemplateLintContext, NativeTemplateLintRefusal,
    NativeTemplateOwnerProfile, NativeTemplateRule, NativeTemplateTextProfile,
};

/// Run `callbacks`, the enabled rules of one registry in its order, over the
/// original bare template.
pub fn lint<'a>(
    policy: NativeLintPolicy<'_>,
    callbacks: &[(&'static str, &dyn NativeTemplateRule)],
    allocator: &'a Allocator,
    source: &'a str,
    filename: &str,
) -> Result<LintResult, NativeTemplateLintRefusal> {
    // Freeze each actual enabled instance's capability once. Later root
    // callbacks cannot widen this intersection, including the empty set.
    let profile = callbacks
        .iter()
        .map(|(_, callback)| callback.attribute_profile())
        .reduce(NativeTemplateAttributeProfile::intersect)
        .unwrap_or_default();
    let owners: Vec<_> = callbacks
        .iter()
        .map(|(_, rule)| rule.owner_profile())
        .collect();
    let owner_profile = owners
        .iter()
        .copied()
        .reduce(NativeTemplateOwnerProfile::intersect)
        .unwrap_or_default();
    let template_callbacks: SmallVec<[usize; 4]> = callbacks
        .iter()
        .enumerate()
        .filter_map(|(ordinal, (_, rule))| rule.reports_in_template_order().then_some(ordinal))
        .collect();
    let block = SourceRoot::new(source)
        .map_err(NativeTemplateLintRefusal::Source)?
        .whole_block();
    let root = ComponentTagAnalysis::parse_in(allocator, block)
        .map_err(NativeTemplateLintRefusal::Parse)?;
    admission::component(root.component())?;
    let mut context = NativeTemplateLintContext::new(policy, &root, filename);
    context.template_callbacks = template_callbacks;
    context.in_template_callback = true;
    for (ordinal, (&(name, callback), &owner)) in callbacks.iter().zip(&owners).enumerate() {
        context.current_rule = name;
        context.current_callback = Some(ordinal);
        context.current_owner_profile = owner;
        callback.run_on_template(&mut context, &root)?;
    }
    context.in_template_callback = false;
    // Root findings are pending. A late refusal discards them wholesale.
    // There is no suppression pre-scan, second tree/header walk or reparse.
    admission::children_with_owner_profile(
        root.component(),
        root.children(),
        profile,
        NativeTemplateTextProfile::LiteralText,
        owner_profile,
        &mut |view| {
            for (ordinal, (&(name, callback), &owner)) in callbacks.iter().zip(&owners).enumerate()
            {
                context.current_rule = name;
                context.current_callback = Some(ordinal);
                context.current_owner_profile = owner;
                callback.run_on_element(&mut context, view)?;
            }
            Ok(())
        },
    )?;
    Ok(context.finish())
}
