//! Vue Single File Component (.vue) compiler.
//!
//! This module follows the Vue.js core structure for parsing and compilation:
//!
//! - `parse` - SFC parsing into descriptor blocks
//! - `compile_script` - Script/script setup compilation
//! - `compile_template` - Template block compilation (DOM and Vapor)
//! - `compile` - Main SFC compilation orchestration
//! - `style` - Style block compilation with scoped CSS
//! - `css` - Low-level CSS compilation with LightningCSS
//!
//! # Example
//!
//! ```ignore
//! use vize_compiler_sfc::{parse_sfc, compile_sfc, SfcParseOptions, SfcCompileOptions};
//!
//! let source = r#"
//! <script setup>
//! import { ref } from 'vue'
//! const count = ref(0)
//! </script>
//! <template>
//!   <button @click="count++">{{ count }}</button>
//! </template>
//! "#;
//!
//! let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
//! let result = compile_sfc(&descriptor, SfcCompileOptions::default()).unwrap();
//! println!("{}", result.code);
//! ```

extern crate vize_shared_lib as vize_carton;

// Core modules - following Vue.js compiler-sfc structure
pub mod bundler;
pub mod compile;
pub mod compile_script;
pub mod compile_template;
pub mod component_output;
pub mod croquis;
pub mod css;
pub mod embedding;
pub(crate) mod module_map;
pub mod module_shape;
pub mod native_vapor;
pub mod native_vapor_setup;
pub use native_vapor::{
    NativeVaporSfcCompilation, NativeVaporSfcCompileError, NativeVaporSfcCompileOptions,
    NativeVaporSfcOutput, compile_native_vapor_sfc,
};
pub use native_vapor_setup::{
    NativeVaporSetupSfcCompilation, NativeVaporSetupSfcCompileError, NativeVaporSetupSfcOutput,
    compile_native_vapor_setup_sfc,
};
#[cfg(feature = "legacy-dom-differential")]
#[doc(hidden)]
pub mod dom_differential;
pub mod native;
pub mod native_scoped_ssr;
pub mod native_ssr;
mod native_ssr_setup;
pub mod rewrite_default;
pub mod script;
#[cfg(feature = "ssr-production-comparison")]
#[doc(hidden)]
pub mod ssr_differential;
pub mod style;
pub mod types;
pub mod vite_plugin;

/// Backward-compatible SFC parser module.
pub mod parse;

// Re-exports for public API
pub use bundler::{
    BundlerCustomBlock, BundlerStyleBlock, SfcBlockAttribute, SfcSrcInfo, TemplateAssetTagRule,
    TemplateAssetUrl, collect_template_asset_urls, extract_custom_blocks, extract_src_info,
    extract_style_blocks, generate_bundler_scope_id, has_scoped_style, is_importable_asset_url,
    strip_css_comments_for_scoped, wrap_scoped_preprocessor_style,
};
pub use compile::compile_sfc_for_adapter_with_project;
pub use compile::compile_sfc_for_adapter_with_project_and_stage_capture;
#[expect(deprecated, reason = "kept exported until removal")]
pub use compile::compile_sfc_with_vue_parser_quirks;
pub use compile::{ScriptCompileResult, compile_sfc, compile_sfc_with_template_syntax};
pub use compile::{
    SfcCompileTarget, SfcTargetsCompileResult, compile_sfc_for_adapter_targets_with_project,
};
pub use compile::{
    SfcScriptOutputMode, compile_sfc_for_adapter,
    compile_sfc_for_adapter_with_experimental_options, compile_sfc_for_adapter_with_nuxt_page_meta,
    compile_sfc_for_adapter_with_stage_capture,
    compile_sfc_for_adapter_with_stage_capture_and_clock,
    compile_sfc_with_custom_elements_template_syntax_and_codegen_options,
    compile_sfc_with_custom_elements_template_syntax_codegen_and_experimental_options,
    compile_sfc_with_template_syntax_and_codegen_options, prepare_root_patterned_template,
};
#[doc(hidden)]
pub use compile::{
    SfcSharedCompileResult, SfcSharedTargetsCompileResult,
    compile_sfc_for_adapter_targets_with_shared_dependencies,
    compile_sfc_for_adapter_with_shared_dependencies,
};
pub use compile_script::props::{
    script_setup_has_semantic_validator_candidates, validate_script_setup_semantics,
    validate_script_setup_semantics_located, validate_script_setup_semantics_with_parses,
};
pub use compile_script::typescript::{
    ensure_javascript_output, is_plain_javascript, transform_tsx_to_automatic_js,
    transform_typescript_to_js,
};
pub use component_output::{
    SfcComponentAssembly, SfcComponentAssemblyError, assemble_sfc_component_output,
    assemble_sfc_component_output_with_shape,
};
pub use css::{
    CssAstResult, CssCompileOptions, CssCompileResult, CssTargets, bundle_css, compile_css,
    compile_style_block, parse_css_ast, print_css_ast,
};
pub use embedding::{EmbeddedSfcCompileResult, compile_sfc_for_embedding};
pub use module_shape::{
    SfcModuleImport, SfcModuleShape, analyze_module_shape, finalize_module_output,
    finalize_module_output_with_map,
};
pub use native::{
    NativeSfcCompilation, NativeSfcCompileError, NativeSfcCompileOptions, NativeSfcOutput,
    compile_native_sfc,
};
#[doc(hidden)]
pub use script::{BatchDependencyNames, SharedDependencyPaths, with_batch_dependency_names};
mod native_selected;
mod native_selected_setup;
pub use native_scoped_ssr::{
    NativeScopedSsrSfcCompilation, NativeScopedSsrSfcCompileError,
    NativeScopedSsrSfcCompileOptions, NativeScopedSsrSfcOutput, compile_native_scoped_ssr_sfc,
};
pub use native_selected::{
    NativeSelectedSfcDomCompilation, NativeSelectedSfcDomError, NativeSelectedSfcDomOptions,
    NativeSelectedSfcDomOutput, compile_native_selected_sfc_dom,
};
pub use native_selected_setup::{
    NativeSelectedSetupSfcDomCompilation, NativeSelectedSetupSfcDomError,
    compile_native_selected_setup_sfc_dom, compile_native_selected_setup_sfc_dom_with_mode,
};
pub use native_ssr::{
    NativeSsrSfcCompilation, NativeSsrSfcCompileError, NativeSsrSfcCompileOptions,
    NativeSsrSfcOutput, compile_native_ssr_sfc,
};
pub use native_ssr_setup::{
    NativeSetupSsrSfcCompilation, NativeSetupSsrSfcCompileError, compile_native_setup_ssr_sfc,
};
pub use parse::parse_sfc;
pub use script::{
    TypeResolutionBatchGuard, begin_type_resolution_batch, join_type_resolution_batch,
};
pub use types::{
    BindingMetadata, BindingType, BlockLocation, PadOption, PropsDestructure, ScriptCompileOptions,
    SfcCompileExperimentalOptions, SfcCompileOptions, SfcCompileResult, SfcCustomBlock,
    SfcDescriptor, SfcError, SfcMacroArtifact, SfcParseOptions, SfcScriptBlock, SfcStyleBlock,
    SfcTemplateBlock, StyleCompileOptions, TemplateCompileOptions,
};
pub use vize_compiler_emitter::targets::dom::DomMode as NativeDomMode;

// Re-export key types from dependencies
pub use vize_atelier_core::CompilerError;
pub use vize_compiler_vdom::compile_template;

#[cfg(test)]
mod compile_tests;
#[cfg(test)]
mod experimental_tests;
#[cfg(test)]
mod parse_tests;
#[cfg(test)]
mod snapshot_tests;
#[cfg(test)]
mod template_tests;

#[cfg(feature = "original-scss-products")]
pub mod scss;
#[cfg(feature = "native-scoped-scss")]
pub use native::style_products::{NativeStyleOptions, NativeStyleOutput, compile_native_styles};
#[cfg(feature = "native-sfc-scss")]
pub use native::{NativeScssSession, compile_native_sfc_with_scss};
