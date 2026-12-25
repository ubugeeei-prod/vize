//! Genuine registered filename callback over the original native bare root.

use vize_ir_l1::markup::ComponentTagAnalysis;
use vize_linter_rule::component_name::{
    EXCEPTION_NAMES, definition_name_stem, is_kebab_case, is_nuxt_route_file, is_pascal_case,
};

use super::ComponentFileNameCasing;
use vize_linter_rule::native::template::{
    NativeTemplateLintContext, NativeTemplateLintRefusal, NativeTemplateRule,
};

impl NativeTemplateRule for ComponentFileNameCasing {
    fn run_on_template<'a>(
        &self,
        context: &mut NativeTemplateLintContext<'_, 'a>,
        root: &ComponentTagAnalysis<'a>,
    ) -> Result<(), NativeTemplateLintRefusal> {
        if !core::ptr::eq(context.owner(), root) {
            return Err(NativeTemplateLintRefusal::SourceMismatch);
        }
        let filename = context.filename();
        if !filename.ends_with(".vue")
            || filename.ends_with(".art.vue")
            || is_nuxt_route_file(filename)
        {
            return Ok(());
        }
        let stem = definition_name_stem(filename);
        if EXCEPTION_NAMES.contains(&stem)
            || stem.starts_with('[')
            || stem.chars().all(|c| c.is_ascii_lowercase())
        {
            return Ok(());
        }
        if !is_pascal_case(stem) && !is_kebab_case(stem) {
            context.warn_root_with_help(
                "vue/component-file-name-casing.message",
                &[("name", stem)],
                "vue/component-file-name-casing.help",
            );
        }
        Ok(())
    }
}
