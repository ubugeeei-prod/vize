//! Append CSS after all script/type findings while their template root is alive.

use super::super::super::css_rules;
use super::{LintResult, Linter};
use vize_compiler_sfc::SfcDescriptor;
use vize_ir_l1::markup::SurfaceTree;

pub(super) fn finish(
    linter: &Linter,
    descriptor: &SfcDescriptor<'_>,
    mut result: LintResult,
    template_surface: Option<&SurfaceTree<'_>>,
) -> LintResult {
    if css_rules::has_active_builtin_css_rules(linter) {
        let owned_template = descriptor.template.as_ref().is_some_and(|template| {
            template.src.is_none()
                && vize_ir_l1::container::lang::is_html_template(template.lang.as_deref())
        });
        css_rules::append_builtin_css_diagnostics(
            linter,
            descriptor,
            &mut result,
            template_surface.filter(|_| owned_template),
        );
    }
    result
}

#[cfg(test)]
mod tests {
    use crate::{LintPreset, Linter};

    #[test]
    fn ownership_corpus_rules_enter_the_native_type_aware_driver() {
        let linter = Linter::with_preset(LintPreset::Incremental).with_enabled_rules(Some(vec![
            "type/require-typed-props".into(),
            "css/no-display-none".into(),
        ]));
        assert!(crate::linter::native_type_aware::has_active_type_aware_rules(&linter));
    }
}
