//! Public Vite helper observations used by the historical compiler cohort.

use super::super::Case;
use vize_compiler_sfc::vite_plugin::{
    resolve_css_imports, rewrite_dynamic_template_imports, rewrite_import_meta_glob_base,
    rewrite_static_asset_urls,
};
use vize_shared_lib::String;

pub(crate) fn vite_helper(case: &Case) -> String {
    let importer = "/project/src/App.vue";
    let source = case.source.as_str();
    match case.options.vite_helper.as_deref() {
        Some("importMetaGlobBase") => rewrite_import_meta_glob_base(source, importer, "/project"),
        Some("cssImports") => resolve_css_imports(source, importer, &[], false, None),
        Some("staticAssetUrls") => rewrite_static_asset_urls(source, &[]),
        Some("dynamicTemplateImports") => rewrite_dynamic_template_imports(source, &[]),
        helper => panic!("unknown fixture Vite helper: {helper:?}"),
    }
}
