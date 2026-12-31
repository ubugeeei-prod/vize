//! Native request classification for the Vite plugin.
//!
//! Vite hook orchestration stays in TypeScript because it depends on Vite's
//! async resolver and plugin context. This module owns the deterministic pieces
//! that are easy to keep fast and strict in Rust: query parsing, virtual module
//! normalization, style virtual suffixes, and Vue boundary detection.

mod boundary;
mod css;
mod css_scope;
pub(crate) use css_scope::scope_functional_list;
mod css_vars;
mod hmr;
pub(crate) mod js_string;
mod middleware;
mod precompile;
mod query;
mod request;
mod resolver;
mod style;
mod transform;
#[cfg(any(windows, test))]
pub mod windows_path;

#[cfg(test)]
mod tests;

pub use css::{CssAliasRule, resolve_css_imports, resolve_css_imports_in, scope_css_for_pipeline};
pub use css_vars::{transform_css_vars_for_pipeline, transform_css_vars_for_pipeline_with_context};
pub use hmr::{HmrHashes, detect_hmr_update_type, generate_hmr_code, has_hmr_changes};
pub use middleware::{
    ViteDevMiddlewareRewrite, normalize_css_module_filename, normalize_dev_middleware_url,
};
pub use precompile::{
    DEFAULT_PRECOMPILE_BATCH_MAX_BYTES, DEFAULT_PRECOMPILE_BATCH_SIZE, PrecompileChunkOptions,
    PrecompileDiff, PrecompileFileMetadata, PrecompileFileMetadataEntry, chunk_precompile_files,
    diff_precompile_files, has_file_metadata_changed, normalize_precompile_batch_size,
};
pub use request::{
    VitePluginRequest, classify_vite_plugin_request, create_virtual_id, from_virtual_id,
    normalize_fs_id_for_build, normalize_virtual_vue_module_id,
};
pub use resolver::{
    ViteIdParts, create_bare_import_bases, create_bare_import_candidates, is_bare_specifier,
    normalize_require_base, normalize_resolved_vue_path, resolve_alias_request,
    resolve_relative_import, resolve_vue_path, split_id_query,
};
pub use transform::{
    DefineReplacement, DynamicImportAliasRule, apply_define_replacements, is_builtin_define,
    rewrite_dynamic_template_imports, rewrite_import_meta_glob_base, rewrite_static_asset_urls,
    should_apply_define_in_virtual_module, to_browser_import_prefix,
};

#[cfg(feature = "original-style-bindings")]
pub use css_vars::transform_original_style_bindings;
