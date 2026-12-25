use super::{
    BlockMarkers, active_builtin_script_rule_entries, entry_may_match,
    has_scriptless_attrs_inheritance, resolved_rule,
};
use crate::Linter;
use vize_compiler_sfc::SfcDescriptor;

pub(super) fn descriptor_needs_template_ast(
    linter: &Linter,
    descriptor: &SfcDescriptor<'_>,
    filename: &str,
) -> bool {
    active_builtin_script_rule_entries(linter, true)
        .any(|entry| resolved_rule(linter, entry).template_check().is_some())
        || (descriptor.script.is_none()
            && descriptor.script_setup.is_none()
            && active_builtin_script_rule_entries(linter, true)
                .any(|entry| resolved_rule(linter, entry).runs_on_scriptless_sfc()))
        || (descriptor.script.is_none()
            && descriptor.script_setup.is_none()
            && has_scriptless_attrs_inheritance(linter, filename))
        || descriptor.script.as_ref().is_some_and(|block| {
            block_has_active_template_ast_rule(linter, block.content.as_ref(), filename, true)
        })
        || descriptor.script_setup.as_ref().is_some_and(|block| {
            block_has_active_template_ast_rule(linter, block.content.as_ref(), filename, false)
        })
}

fn block_has_active_template_ast_rule(
    linter: &Linter,
    source: &str,
    filename: &str,
    is_plain_script: bool,
) -> bool {
    let markers = BlockMarkers::new(source);
    active_builtin_script_rule_entries(linter, true).any(|entry| {
        let rule = resolved_rule(linter, entry);
        rule.uses_template_ast()
            && (is_plain_script || rule.runs_on_script_setup())
            && entry_may_match(linter, entry, &markers, filename)
    })
}

/// Whether an active template check looks for a name `template` can spell.
///
/// A name is spelled literally, through a JavaScript escape, or through a
/// character reference: a numeric one, or `&dollar;`, the only named one that
/// decodes to a character of these names.
pub(super) fn template_may_reference(
    linter: &Linter,
    template: &vize_linter_rule::markup::LintInput<'_>,
) -> bool {
    let source = template.surface().source.as_bytes();
    let spells = |text: &str| memchr::memmem::find(source, text.as_bytes()).is_some();
    let mut names = active_builtin_script_rule_entries(linter, true)
        .filter_map(|entry| resolved_rule(linter, entry).template_check())
        .map(|rule| rule.reference_name())
        .peekable();
    names.peek().is_some() && (names.any(spells) || ["\\", "&#", "&dollar"].into_iter().any(spells))
}
