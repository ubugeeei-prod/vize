use napi_derive::napi;

#[napi(object)]
pub struct StyleBlockNapi {
    pub content: String,
    pub src: Option<String>,
    pub lang: Option<String>,
    pub scoped: bool,
    pub module: bool,
    pub module_name: Option<String>,
    pub index: u32,
}

#[napi(object)]
pub struct SfcBlockAttributeNapi {
    pub name: String,
    pub value: Option<String>,
}

#[napi(object)]
pub struct CustomBlockNapi {
    pub block_type: String,
    pub content: String,
    pub src: Option<String>,
    pub attrs: Vec<SfcBlockAttributeNapi>,
    pub index: u32,
}

#[napi(object)]
pub struct SfcSrcInfoNapi {
    pub script_src: Option<String>,
    pub template_src: Option<String>,
}

#[napi(object)]
pub struct TemplateAssetUrlNapi {
    pub url: String,
    pub var_name: String,
}

#[napi(object)]
pub struct TemplateAssetTagRuleNapi {
    pub tag: String,
    pub attrs: Vec<String>,
}

#[napi(object)]
pub struct MacroArtifactNapi {
    pub kind: String,
    pub name: String,
    pub source: String,
    pub content: String,
    pub module_code: Option<String>,
    pub start: u32,
    pub end: u32,
}

#[napi(object)]
#[derive(Default)]
pub struct SfcParseOptionsNapi {
    pub filename: Option<String>,
    /// Include effective parser attributes in authored name order.
    pub include_attrs: Option<bool>,
}

#[napi(object)]
#[derive(Default)]
pub struct SfcCompileOptionsNapi {
    pub whitespace: Option<String>,
    /// Digest of a `vue.plugins` plan registered with `registerPluginPlan`;
    /// its directive contracts apply to this compile (#13074).
    pub plugin_plan: Option<String>,
    pub filename: Option<String>,
    pub mode: Option<String>,
    pub source_map: Option<bool>,
    pub ssr: Option<bool>,
    pub vapor: Option<bool>,
    /// Use the indexed Vapor createIf protocol from Vue 3.6.0-rc.20.
    pub vapor_indexed_if: Option<bool>,
    /// Extract Nuxt page metadata only when its integration opts in.
    pub nuxt_page_meta: Option<bool>,
    /// Fallback tsconfig when an input has no nearest user project.
    pub type_resolution_fallback_tsconfig: Option<String>,
    pub custom_renderer: Option<bool>,
    pub custom_elements: Option<Vec<String>>,
    pub template_syntax: Option<String>,
    pub experimental_in_tag_comments: Option<bool>,
    pub experimental_patterned_template: Option<bool>,
    pub experimental_self_component: Option<bool>,
    pub experimental_strict_slot_children: Option<bool>,
    pub experimental_server_script: Option<bool>,
    /// Map the render code back to the template as well as the script. Off by
    /// default: composing the template's map costs a requested-map compile a
    /// second template lane until the native emitter records its own links.
    pub template_source_map: Option<bool>,
    /// Source of compiler-generated Vue helper imports. Authored module imports
    /// and the SSR renderer module retain their independently selected sources.
    pub runtime_module_name: Option<String>,
    /// Runtime global expression for standalone (`mode: "function"`) output.
    pub runtime_global_name: Option<String>,
    /// Runtime dialect selector; omitted or "3" uses Vue 3.
    /// Legacy selectors are rejected until their native runtime backend is available.
    pub vue_version: Option<String>,
    pub style_trim: Option<bool>,
    pub template_cache_handlers: Option<bool>,
    pub template_comments: Option<bool>,
    pub template_hoist_static: Option<bool>,
    pub template_prefix_identifiers: Option<bool>,
    /// Reactive props destructuring: true (default), false, or "error".
    pub props_destructure: Option<napi::bindgen_prelude::Either<bool, String>>,
    /// Inline the render function into `setup()` and keep the ES module.
    ///
    /// This is the production bundler shape. It does not rewrite imports onto a
    /// Vue global; that remains `mode: "function"`.
    pub inline_template: Option<bool>,
    /// Drop dev-only prop runtime types and `required` flags.
    pub is_prod: Option<bool>,
    /// Preserve TypeScript in output when true
    pub is_ts: Option<bool>,
    /// Scope ID for scoped CSS (e.g., "data-v-abc123")
    pub scope_id: Option<String>,
}

/// One runtime import binding in the emitted module.
#[napi(object)]
#[derive(Default)]
pub struct ModuleImportNapi {
    pub source: String,
    pub local: String,
    pub namespace: bool,
}

impl From<vize_compiler_sfc::module_shape::SfcModuleImport> for ModuleImportNapi {
    fn from(import: vize_compiler_sfc::module_shape::SfcModuleImport) -> Self {
        Self {
            source: import.source.to_string(),
            local: import.local.to_string(),
            namespace: import.namespace,
        }
    }
}

/// The emitted module's shape, so the JS plugins do not re-parse it (#3425).
///
/// Absent when the module did not parse, in which case consumers retain their
/// established fallback or fail closed.
#[napi(object)]
#[derive(Default)]
pub struct ModuleShapeNapi {
    pub has_default_export: bool,
    pub has_sfc_main_defined: bool,
    pub has_named_render_export: bool,
    pub has_named_ssr_render_export: bool,
    pub default_export_start: Option<u32>,
    pub default_export_keyword_end: Option<u32>,
    pub default_export_end: Option<u32>,
    pub default_export_is_sfc_main: bool,
    pub default_export_local: Option<String>,
    pub imports: Vec<ModuleImportNapi>,
    pub has_side_effect_import: bool,
    pub has_reexport: bool,
    pub has_dynamic_import: bool,
}

impl From<vize_compiler_sfc::module_shape::SfcModuleShape> for ModuleShapeNapi {
    fn from(shape: vize_compiler_sfc::module_shape::SfcModuleShape) -> Self {
        Self {
            has_default_export: shape.has_default_export,
            has_sfc_main_defined: shape.has_sfc_main_defined,
            has_named_render_export: shape.has_named_render_export,
            has_named_ssr_render_export: shape.has_named_ssr_render_export,
            default_export_start: shape.default_export_start,
            default_export_keyword_end: shape.default_export_keyword_end,
            default_export_end: shape.default_export_end,
            default_export_is_sfc_main: shape.default_export_is_sfc_main,
            default_export_local: shape.default_export_local.map(|name| name.to_string()),
            imports: shape.imports.into_iter().map(Into::into).collect(),
            has_side_effect_import: shape.has_side_effect_import,
            has_reexport: shape.has_reexport,
            has_dynamic_import: shape.has_dynamic_import,
        }
    }
}

/// One compile error on its own, with its place in the source the compile
/// received when it has one.
#[napi(object)]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SfcErrorDetailNapi {
    /// The error's own message: a template error's, not the rendered list.
    pub message: String,
    /// The `SfcError` code, or a template error's `ErrorCode` name.
    pub code: Option<String>,
    /// One-based line.
    pub line: Option<u32>,
    /// Zero-based column, in UTF-16 code units.
    pub column: Option<u32>,
    pub end_line: Option<u32>,
    pub end_column: Option<u32>,
}

#[napi(object)]
pub struct SfcCompileResultNapi {
    /// Project authority for configuration watches shared across components.
    pub type_project: Option<TypeProjectContextNapi>,
    pub code: String,
    /// Source Map v3 document (JSON) describing `code`, present only when
    /// `sourceMap` was requested and at least one emitted token maps to the
    /// authored file (#3399). It is the compiler's structured SFC module map;
    /// its single `sources` entry is the authored `.vue` path.
    pub map: Option<String>,
    pub css: Option<String>,
    pub errors: Vec<String>,
    /// What `errors` reports, error by error and located. Absent without errors.
    pub error_details: Option<Vec<SfcErrorDetailNapi>>,
    pub warnings: Vec<String>,
    pub template_hash: Option<String>,
    pub style_hash: Option<String>,
    pub script_hash: Option<String>,
    pub has_scoped: bool,
    pub styles: Vec<StyleBlockNapi>,
    pub custom_blocks: Vec<CustomBlockNapi>,
    pub macro_artifacts: Vec<MacroArtifactNapi>,
    pub module_shape: Option<ModuleShapeNapi>,
    /// Files the compile read besides the SFC (pug `include`s).
    pub dependencies: Option<Vec<String>>,
}

#[napi(object)]
#[derive(Default)]
pub struct BatchCompileOptionsNapi {
    pub whitespace: Option<String>,
    /// Digest of a `vue.plugins` plan registered with `registerPluginPlan`;
    /// its directive contracts apply to this compile (#13074).
    pub plugin_plan: Option<String>,
    pub mode: Option<String>,
    pub ssr: Option<bool>,
    pub vapor: Option<bool>,
    /// Use the indexed Vapor createIf protocol from Vue 3.6.0-rc.20.
    pub vapor_indexed_if: Option<bool>,
    /// Extract Nuxt page metadata only when its integration opts in.
    pub nuxt_page_meta: Option<bool>,
    /// Fallback tsconfig when inputs have no nearest user project.
    pub type_resolution_fallback_tsconfig: Option<String>,
    pub custom_renderer: Option<bool>,
    pub custom_elements: Option<Vec<String>>,
    pub template_syntax: Option<String>,
    pub experimental_in_tag_comments: Option<bool>,
    pub experimental_patterned_template: Option<bool>,
    pub experimental_self_component: Option<bool>,
    pub experimental_strict_slot_children: Option<bool>,
    pub experimental_server_script: Option<bool>,
    /// Map the render code back to the template as well as the script. Off by
    /// default: composing the template's map costs a requested-map compile a
    /// second template lane until the native emitter records its own links.
    pub template_source_map: Option<bool>,
    /// Source of compiler-generated Vue helper imports. Authored module imports
    /// and the SSR renderer module retain their independently selected sources.
    pub runtime_module_name: Option<String>,
    /// Runtime global expression for standalone (`mode: "function"`) output.
    pub runtime_global_name: Option<String>,
    /// Runtime dialect selector; omitted or "3" uses Vue 3.
    /// Legacy selectors are rejected until their native runtime backend is available.
    pub vue_version: Option<String>,
    pub style_trim: Option<bool>,
    pub template_cache_handlers: Option<bool>,
    pub template_comments: Option<bool>,
    pub template_hoist_static: Option<bool>,
    pub template_prefix_identifiers: Option<bool>,
    /// Reactive props destructuring: true (default), false, or "error".
    pub props_destructure: Option<napi::bindgen_prelude::Either<bool, String>>,
    /// Inline the render function into `setup()` and keep the ES module.
    pub inline_template: Option<bool>,
    /// Drop dev-only prop runtime types and `required` flags.
    pub is_prod: Option<bool>,
    /// Preserve TypeScript in output when true
    pub is_ts: Option<bool>,
    /// Worker threads for this call (1-256). Omit to use Rayon's global pool.
    /// Concurrent explicit calls share a process-wide 256-worker budget.
    /// Capacity exhaustion fails immediately with a `WouldDeadlock` error.
    pub threads: Option<u32>,
    /// Include per-block style metadata (incl. `styles[].content`). Default OFF.
    ///
    /// `code`/`css` are always materialized; the per-block `styles` payload
    /// re-sends the raw CSS that `css` already carries, so the default boundary
    /// omits it to avoid duplicate UTF-8 -> V8 copies. Consumers that need the
    /// preprocessor/CSS-modules metadata opt in explicitly.
    pub include_styles: Option<bool>,
    /// Include parsed custom blocks. Default OFF.
    pub include_custom_blocks: Option<bool>,
    /// Include compile-time macro artifacts. Default OFF.
    pub include_macro_artifacts: Option<bool>,
    /// Include template/style/script content hashes (for HMR). Default OFF.
    pub include_hashes: Option<bool>,
    /// Emit a Source Map v3 document per file (`map`). Default OFF.
    ///
    /// The pre-compile batch is the path every build takes, so a production
    /// build with `build.sourcemap` on has to be able to ask for maps here or
    /// the bundle's maps point at the virtual module instead of the `.vue`
    /// file (#3399).
    pub include_source_map: Option<bool>,
    /// Give consecutive results with equal `dependencies` one frozen array
    /// instead of a fresh mutable array each. Default OFF.
    ///
    /// Components typed through one barrel list the same hundreds of paths,
    /// and filling a JavaScript array element by element is most of what
    /// returning them costs. A host that only reads the lists opts in.
    pub share_dependency_arrays: Option<bool>,
}

#[napi(object)]
pub struct BatchCompileResultNapi {
    pub success: u32,
    pub failed: u32,
    pub input_bytes: u32,
    pub output_bytes: u32,
    pub time_ms: f64,
}

#[napi(object)]
pub struct BatchFileInputNapi {
    pub path: String,
    pub source: String,
    /// Optional bundler-owned identity. Supplying it keeps batch and on-demand
    /// compilation on the same project-relative scope-id algorithm.
    pub scope_id: Option<String>,
}

#[napi(object)]
pub struct BatchFileResultNapi {
    /// Project authority for configuration watches shared across components.
    pub type_project: Option<TypeProjectContextNapi>,
    pub path: String,
    pub code: String,
    /// Source Map v3 document (JSON) describing `code`, present only when
    /// `includeSourceMap` was requested and an emitted token maps to the
    /// authored file (#3399).
    pub map: Option<String>,
    pub css: Option<String>,
    pub scope_id: String,
    pub has_scoped: bool,
    pub errors: Vec<String>,
    /// What `errors` reports, error by error and located. Absent without errors.
    pub error_details: Option<Vec<SfcErrorDetailNapi>>,
    pub warnings: Vec<String>,
    pub template_hash: Option<String>,
    pub style_hash: Option<String>,
    pub script_hash: Option<String>,
    pub styles: Vec<StyleBlockNapi>,
    pub custom_blocks: Vec<CustomBlockNapi>,
    pub macro_artifacts: Vec<MacroArtifactNapi>,
    pub module_shape: Option<ModuleShapeNapi>,
    /// Files the compile read besides the SFC (pug `include`s).
    pub dependencies: Option<Vec<String>>,
}

#[napi(object)]
pub struct BatchCompileResultWithFilesNapi {
    pub results: Vec<BatchFileResultNapi>,
    pub success_count: u32,
    pub failed_count: u32,
    pub time_ms: f64,
}

#[napi(object)]
pub struct TypeProjectContextNapi {
    pub root: String,
    pub revision: String,
}

mod conversions;
pub(super) use conversions::{dependencies_to_napi, macro_artifacts_to_napi, type_project_to_napi};

pub(super) fn style_blocks_to_napi(
    styles: &[vize_compiler_sfc::SfcStyleBlock],
) -> Vec<StyleBlockNapi> {
    styles
        .iter()
        .enumerate()
        .map(|(index, style)| {
            let module_attr = style.attrs.get("module");
            let module_name = module_attr.and_then(|value| {
                let value = value.as_ref();
                if value.is_empty() {
                    None
                } else {
                    Some(value.into())
                }
            });

            StyleBlockNapi {
                content: style.content.as_ref().into(),
                src: style.src.as_deref().map(Into::into),
                lang: style.lang.as_deref().map(Into::into),
                scoped: style.scoped,
                module: module_attr.is_some(),
                module_name,
                index: index as u32,
            }
        })
        .collect()
}

pub(super) fn custom_blocks_to_napi(
    blocks: &[vize_compiler_sfc::SfcCustomBlock],
) -> Vec<CustomBlockNapi> {
    blocks
        .iter()
        .enumerate()
        .map(|(index, block)| {
            let mut attrs = block
                .attrs
                .iter()
                .map(|(name, value)| SfcBlockAttributeNapi {
                    name: name.as_ref().into(),
                    value: (!value.is_empty()).then(|| value.as_ref().into()),
                })
                .collect::<Vec<_>>();
            attrs.sort_by(|left, right| left.name.cmp(&right.name));
            CustomBlockNapi {
                block_type: block.block_type.as_ref().into(),
                content: block.content.as_ref().into(),
                src: block.attrs.get("src").map(|value| value.as_ref().into()),
                attrs,
                index: index as u32,
            }
        })
        .collect()
}
