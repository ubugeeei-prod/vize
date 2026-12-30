use super::codegen_options::sfc_codegen_options;
use super::error_details::error_details;
use napi::{Result, Status};
use napi_derive::napi;
use vize_compiler_sfc::module_shape::finalize_module_output_with_map;
use vize_shared_lib::cstr;

use super::types::ModuleShapeNapi;
use super::vue_version::resolve_sfc_vue_version;
use super::{
    experimentals::ExperimentalTemplateOptions,
    types::{
        SfcCompileOptionsNapi, SfcCompileResultNapi, custom_blocks_to_napi, dependencies_to_napi,
        macro_artifacts_to_napi, style_blocks_to_napi, type_project_to_napi,
    },
};
use crate::template_syntax::resolve_template_syntax;
use crate::whitespace::resolve_whitespace;

#[napi(js_name = "compileSfc")]
pub fn compile_sfc(
    source: String,
    options: Option<SfcCompileOptionsNapi>,
) -> Result<SfcCompileResultNapi> {
    use vize_compiler_sfc::{SfcParseOptions, parse_sfc as sfc_parse};

    let opts = options.unwrap_or_default();
    let vue_version = resolve_sfc_vue_version(opts.vue_version.as_deref())?;
    let type_projects = vize::type_projects::ImportedTypeProjects::new(
        opts.type_resolution_fallback_tsconfig.as_deref(),
    );
    let filename: vize_shared_lib::CompactString =
        opts.filename.as_deref().unwrap_or("anonymous.vue").into();
    let parse_opts = SfcParseOptions {
        filename: filename.clone(),
        ..Default::default()
    };

    let descriptor = match sfc_parse(&source, parse_opts) {
        Ok(d) => d,
        Err(e) => {
            return Ok(SfcCompileResultNapi {
                code: String::new(),
                map: None,
                css: None,
                error_details: error_details(&source, None, std::slice::from_ref(&e)),
                errors: vec![e.message.into()],
                warnings: vec![],
                template_hash: None,
                style_hash: None,
                script_hash: None,
                has_scoped: false,
                styles: vec![],
                custom_blocks: vec![],
                macro_artifacts: vec![],
                dependencies: None,
                module_shape: None,
                type_project: None,
            });
        }
    };

    with_script_stack(&descriptor, || {
        compile_descriptor(&descriptor, opts, vue_version, &type_projects, filename)
    })
}

/// Both the calling thread and Rayon's global workers can have small stacks.
/// Include module finalization, which walks the generated script again.
pub(super) fn with_script_stack<R>(
    descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
    compile: impl FnOnce() -> R,
) -> R {
    let script_len = descriptor
        .script
        .iter()
        .chain(&descriptor.script_setup)
        .map(|block| block.content.len())
        .sum();
    vize_shared_lib::recursion::with_stack_for_script(script_len, compile)
}

fn compile_descriptor(
    descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
    opts: SfcCompileOptionsNapi,
    vue_version: vize_shared_lib::config::VueVersion,
    type_projects: &vize::type_projects::ImportedTypeProjects,
    filename: vize_shared_lib::CompactString,
) -> Result<SfcCompileResultNapi> {
    use vize_compiler_sfc::{
        ScriptCompileOptions, SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode,
        StyleCompileOptions, TemplateCompileOptions, compile_sfc_for_adapter_with_project,
    };

    let template_hash: Option<String> = descriptor.template_hash().map(Into::into);
    let style_hash: Option<String> = descriptor.style_hash().map(Into::into);
    let script_hash: Option<String> = descriptor.script_hash().map(Into::into);
    let styles = style_blocks_to_napi(&descriptor.styles);
    let custom_blocks = custom_blocks_to_napi(&descriptor.custom_blocks);
    let has_scoped = descriptor.styles.iter().any(|s| s.scoped);
    let vapor = opts.vapor.unwrap_or(false);
    let directive_contracts =
        crate::napi::plugin_plan::compile_directives(opts.plugin_plan.as_deref())?;
    let is_ts = opts.is_ts.unwrap_or(false);
    let props_destructure = super::props_destructure::resolve(opts.props_destructure.as_ref())?;
    let source_map = opts.source_map.unwrap_or(false);
    let experimentals = ExperimentalTemplateOptions::from_compile(&opts);
    let template_syntax = resolve_template_syntax(opts.template_syntax.as_deref())
        .map_err(|message| napi::Error::new(Status::InvalidArg, message))?;
    let whitespace = resolve_whitespace(opts.whitespace.as_deref())
        .map_err(|message| napi::Error::new(Status::InvalidArg, message))?;
    let shape = super::batch_helpers::sfc_output_shape(
        opts.mode.as_deref(),
        opts.inline_template,
        opts.is_prod,
    );
    let custom_elements = vize_atelier_core::options::CustomElementMatcher::from_patterns(
        crate::types::custom_element_patterns(opts.custom_elements.as_deref()),
    );
    let external_scope_id: Option<vize_shared_lib::CompactString> = opts
        .scope_id
        .as_ref()
        .map(|sid| sid.strip_prefix("data-v-").unwrap_or(sid).into());
    let template_compiler_options = {
        let scope_id = if has_scoped {
            external_scope_id
                .as_ref()
                .map(|scope_id| cstr!("data-v-{scope_id}"))
        } else {
            None
        };
        let mut dom_options = experimentals.dom_options();
        dom_options.scope_id = scope_id;
        dom_options.directive_contracts = directive_contracts;
        if let Some(value) = opts.template_cache_handlers {
            dom_options.cache_handlers = value;
        }
        if let Some(value) = opts.template_comments {
            dom_options.comments = value;
        }
        if let Some(value) = opts.template_hoist_static {
            dom_options.hoist_static = value;
        }
        if let Some(value) = opts.template_prefix_identifiers {
            dom_options.prefix_identifiers = value;
        }
        Some(dom_options)
    };

    let compile_opts = SfcCompileOptions {
        parse: SfcParseOptions {
            filename: filename.clone(),
            ..Default::default()
        },
        script: ScriptCompileOptions {
            props_destructure,
            id: Some(filename.clone()),
            inline_template: shape.standalone,
            is_ts,
            ..Default::default()
        },
        template: TemplateCompileOptions {
            id: Some(filename.clone()),
            scoped: has_scoped,
            ssr: opts.ssr.unwrap_or(false),
            is_ts,
            is_prod: shape.is_prod,
            custom_renderer: opts.custom_renderer.unwrap_or(false),
            dialect: vue_version,
            compiler_options: template_compiler_options,
            ..Default::default()
        },
        style: StyleCompileOptions {
            id: filename,
            scoped: has_scoped,
            trim: opts.style_trim.unwrap_or(false),
            ..Default::default()
        },
        vapor,
        scope_id: external_scope_id,
    };

    let compile_result = type_projects
        .for_descriptor(
            descriptor,
            std::path::Path::new(opts.filename.as_deref().unwrap_or("anonymous.vue")),
        )
        .and_then(|type_project| {
            super::codegen_options::with_sfc_options(whitespace, opts.vapor_indexed_if, || {
                compile_sfc_for_adapter_with_project(
                    descriptor,
                    compile_opts,
                    template_syntax,
                    custom_elements,
                    // A requested map is the compiler's structured SFC module map.
                    sfc_codegen_options(
                        source_map,
                        opts.runtime_module_name.as_deref(),
                        opts.runtime_global_name.as_deref(),
                    ),
                    if shape.inline_render {
                        SfcScriptOutputMode::InlineTemplate
                    } else {
                        SfcScriptOutputMode::SeparateTemplate
                    },
                    experimentals.sfc_options(),
                    opts.nuxt_page_meta.unwrap_or(false),
                    type_project.as_deref(),
                )
                .map(|result| {
                    (
                        type_project.track(result),
                        type_project_to_napi(&type_project),
                    )
                })
            })
        });

    match compile_result {
        Ok((result, type_project)) => {
            // The emitter is the last stop before the bundler, so the code
            // crossing this boundary must already be plain JavaScript — the JS
            // plugin no longer re-strips it. `is_ts` callers opted out: they
            // asked for TypeScript in the output and strip it themselves.
            // Stripping TypeScript re-prints the module, so the map is carried
            // through that pass to describe the bytes the bundler receives
            // (#3399).
            let (code, shape, map) =
                finalize_module_output_with_map(result.code, is_ts, result.map);
            let code: String = code.into();
            let module_shape = shape.map(ModuleShapeNapi::from);
            let map = map.and_then(|map| serde_json::to_string(&map).ok());
            Ok(SfcCompileResultNapi {
                code,
                map,
                css: result.css.map(Into::into),
                error_details: error_details(&descriptor.source, Some(descriptor), &result.errors),
                errors: result
                    .errors
                    .into_iter()
                    .map(|e| e.message.into())
                    .collect(),
                warnings: result
                    .warnings
                    .into_iter()
                    .map(|e| e.message.into())
                    .collect(),
                template_hash: template_hash.clone(),
                style_hash: style_hash.clone(),
                script_hash: script_hash.clone(),
                has_scoped,
                styles,
                custom_blocks,
                macro_artifacts: macro_artifacts_to_napi(result.macro_artifacts),
                dependencies: dependencies_to_napi(result.dependencies),
                module_shape,
                type_project,
            })
        }
        Err(e) => Ok(SfcCompileResultNapi {
            code: String::new(),
            map: None,
            css: None,
            error_details: error_details(
                &descriptor.source,
                Some(descriptor),
                std::slice::from_ref(&e),
            ),
            errors: vec![e.message.into()],
            warnings: vec![],
            template_hash,
            style_hash,
            script_hash,
            has_scoped,
            styles,
            custom_blocks,
            macro_artifacts: vec![],
            dependencies: None,
            module_shape: None,
            type_project: None,
        }),
    }
}

#[cfg(test)]
mod whitespace_tests {
    use super::*;

    #[test]
    fn sfc_whitespace_preserve_changes_client_and_ssr_output() {
        let source = "<template><p>foo  \n  bar <i /></p></template>";
        for ssr in [false, true] {
            let compile_with = |whitespace: Option<&str>| {
                compile_sfc(
                    source.to_string(),
                    Some(SfcCompileOptionsNapi {
                        ssr: Some(ssr),
                        whitespace: whitespace.map(str::to_string),
                        ..Default::default()
                    }),
                )
                .expect("compile should return a result")
            };
            let default = compile_with(None);
            let preserved = compile_with(Some("preserve"));
            assert!(default.errors.is_empty(), "{:?}", default.errors);
            assert!(preserved.errors.is_empty(), "{:?}", preserved.errors);
            assert_ne!(default.code, preserved.code, "ssr={ssr}");
            if ssr {
                insta::assert_snapshot!("sfc_whitespace_preserve_ssr", preserved.code);
            } else {
                insta::assert_snapshot!("sfc_whitespace_preserve_client", preserved.code);
            }
        }
    }
}
