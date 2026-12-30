use super::codegen_options::sfc_codegen_options;
use super::compile::with_script_stack;
use super::error_details::error_details;
use napi::{Env, Result, Status, bindgen_prelude::Object};
use napi_derive::napi;
use rayon::prelude::{IntoParallelIterator, ParallelIterator};
use std::{
    sync::atomic::{AtomicUsize, Ordering},
    time::Instant,
};
use vize_compiler_sfc::module_shape::finalize_module_output_with_map;
use vize_shared_lib::cstr;

use super::batch_products::{BatchProducts, CompileCall, OwnedProducts, SharedProducts};
use super::types::ModuleShapeNapi;
use super::vue_version::resolve_sfc_vue_version;
use super::{
    experimentals::ExperimentalTemplateOptions,
    thread_pool::BatchThreadPool,
    types::{
        BatchCompileOptionsNapi, BatchCompileResultWithFilesNapi, BatchFileInputNapi,
        BatchFileResultNapi, custom_blocks_to_napi, dependencies_to_napi, macro_artifacts_to_napi,
        style_blocks_to_napi, type_project_to_napi,
    },
};
use crate::template_syntax::resolve_template_syntax;
use crate::whitespace::resolve_whitespace;

#[napi(
    js_name = "compileSfcBatchWithResults",
    ts_return_type = "BatchCompileResultWithFilesNapi"
)]
pub fn compile_sfc_batch_with_results_napi<'env>(
    env: &'env Env,
    files: Vec<BatchFileInputNapi>,
    options: Option<BatchCompileOptionsNapi>,
) -> Result<Object<'env>> {
    let share = super::batch_boundary::shares_dependency_arrays(options.as_ref());
    let packet = vize_compiler_sfc::with_batch_dependency_names(files.len(), |names| {
        compile_sfc_batch_with_products(files, options, SharedProducts(names))
    })?;
    super::batch_boundary::with_shared_results(env, packet, share)
}

/// Compile the ordered batch into owned Rust products before JavaScript conversion.
pub fn compile_sfc_batch_with_results(
    files: Vec<BatchFileInputNapi>,
    options: Option<BatchCompileOptionsNapi>,
) -> Result<BatchCompileResultWithFilesNapi> {
    compile_sfc_batch_with_products(files, options, OwnedProducts)
}

pub(super) fn compile_sfc_batch_with_products<M: BatchProducts>(
    files: Vec<BatchFileInputNapi>,
    options: Option<BatchCompileOptionsNapi>,
    mode: M,
) -> Result<M::Batch> {
    let opts = options.unwrap_or_default();
    let vue_version = resolve_sfc_vue_version(opts.vue_version.as_deref())?;
    BatchThreadPool::new(opts.threads)?
        .install(|| compile_sfc_batch_with_results_inner(files, opts, vue_version, &mode))
}

fn compile_sfc_batch_with_results_inner<M: BatchProducts>(
    files: Vec<BatchFileInputNapi>,
    opts: BatchCompileOptionsNapi,
    vue_version: vize_shared_lib::config::VueVersion,
    mode: &M,
) -> Result<M::Batch> {
    use vize_compiler_sfc::{
        ScriptCompileOptions, SfcCompileOptions, SfcParseOptions, SfcScriptOutputMode,
        StyleCompileOptions, TemplateCompileOptions, parse_sfc as sfc_parse,
    };
    let type_projects = vize::type_projects::ImportedTypeProjects::new(
        opts.type_resolution_fallback_tsconfig.as_deref(),
    );

    let total_count = files.len();
    let success_count = AtomicUsize::new(0);
    let ssr = opts.ssr.unwrap_or(false);
    let vapor = opts.vapor.unwrap_or(false);
    let props_destructure = super::props_destructure::resolve(opts.props_destructure.as_ref())?;
    let directive_contracts =
        crate::napi::plugin_plan::compile_directives(opts.plugin_plan.as_deref())?;
    let is_ts = opts.is_ts.unwrap_or(false);
    let custom_renderer = opts.custom_renderer.unwrap_or(false);
    let custom_elements = vize_atelier_core::options::CustomElementMatcher::from_patterns(
        crate::types::custom_element_patterns(opts.custom_elements.as_deref()),
    );
    let experimentals = ExperimentalTemplateOptions::from_batch(&opts);
    let template_syntax = resolve_template_syntax(opts.template_syntax.as_deref())
        .map_err(|message| napi::Error::new(Status::InvalidArg, message))?;
    let whitespace = resolve_whitespace(opts.whitespace.as_deref())
        .map_err(|message| napi::Error::new(Status::InvalidArg, message))?;
    let shape = super::batch_helpers::sfc_output_shape(
        opts.mode.as_deref(),
        opts.inline_template,
        opts.is_prod,
    );
    let script_output = if shape.inline_render {
        SfcScriptOutputMode::InlineTemplate
    } else {
        SfcScriptOutputMode::SeparateTemplate
    };
    // Heavy/optional payloads are opt-in so the default boundary stays lean:
    // `code`/`css` are always materialized eagerly (fairness), but the per-block
    // `styles` (which re-sends the CSS `css` already carries), custom blocks,
    // macro artifacts and content hashes are skipped unless the caller asks.
    let include_styles = opts.include_styles.unwrap_or(false);
    let include_custom_blocks = opts.include_custom_blocks.unwrap_or(false);
    let include_macro_artifacts = opts.include_macro_artifacts.unwrap_or(false);
    let include_hashes = opts.include_hashes.unwrap_or(false);
    let include_source_map = opts.include_source_map.unwrap_or(false);
    let start = Instant::now();
    // Snapshot the filesystem for this batch: imported-type resolution treats
    // every file it stats as stable for the batch's duration, so the second and
    // later hits of a shared types barrel skip their revalidation syscalls.
    // The named guard must stay alive until the parallel collection has joined.
    #[deny(let_underscore_drop)]
    let _type_resolution_batch = vize_compiler_sfc::join_type_resolution_batch();

    // Indexed parallel map keeps results in input order (deterministic) and
    // collects lock-free, replacing the previous contended `Mutex<Vec>`.
    let results: Vec<M::Row> = files
        .into_par_iter()
        .map(|file| {
            let scope_id: vize_shared_lib::String = file.scope_id.as_deref().map_or_else(
                || vize_compiler_sfc::generate_bundler_scope_id(&file.path, None, false, None),
                Into::into,
            );
            let filename_cs: vize_shared_lib::CompactString = file.path.as_str().into();
            let descriptor = match sfc_parse(
                &file.source,
                SfcParseOptions {
                    filename: filename_cs.clone(),
                    ..Default::default()
                },
            ) {
                Ok(descriptor) => descriptor,
                Err(error) => {
                    return M::row(
                        BatchFileResultNapi {
                            path: file.path,
                            code: String::new(),
                            map: None,
                            css: None,
                            scope_id: scope_id.into(),
                            has_scoped: false,
                            error_details: error_details(
                                &file.source,
                                None,
                                std::slice::from_ref(&error),
                            ),
                            errors: vec![error.message.into()],
                            warnings: vec![],
                            template_hash: None,
                            style_hash: None,
                            script_hash: None,
                            styles: vec![],
                            custom_blocks: vec![],
                            macro_artifacts: vec![],
                            dependencies: None,
                            module_shape: None,
                            type_project: None,
                        },
                        M::Paths::default(),
                    );
                }
            };

            let (template_hash, style_hash, script_hash) = if include_hashes {
                (
                    descriptor.template_hash().map(Into::into),
                    descriptor.style_hash().map(Into::into),
                    descriptor.script_hash().map(Into::into),
                )
            } else {
                (None, None, None)
            };
            let styles = if include_styles {
                style_blocks_to_napi(&descriptor.styles)
            } else {
                vec![]
            };
            let custom_blocks = if include_custom_blocks {
                custom_blocks_to_napi(&descriptor.custom_blocks)
            } else {
                vec![]
            };
            let has_scoped = descriptor.styles.iter().any(|s| s.scoped);
            let template_compiler_options = {
                let mut dom_options = experimentals.dom_options();
                dom_options.directive_contracts = directive_contracts.clone();
                dom_options.scope_id = has_scoped.then(|| cstr!("data-v-{scope_id}"));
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
            // `parse.filename` is left empty: compile falls back to `script.id`,
            // which carries the same value, so no per-file clone is needed.
            // `template.id` is never read by the template compiler.
            let compile_opts = SfcCompileOptions {
                parse: SfcParseOptions::default(),
                script: ScriptCompileOptions {
                    props_destructure,
                    id: Some(filename_cs.clone()),
                    inline_template: shape.standalone,
                    is_ts,
                    ..Default::default()
                },
                template: TemplateCompileOptions {
                    scoped: has_scoped,
                    ssr,
                    is_ts,
                    is_prod: shape.is_prod,
                    custom_renderer,
                    dialect: vue_version,
                    compiler_options: template_compiler_options,
                    ..Default::default()
                },
                style: StyleCompileOptions {
                    id: filename_cs,
                    scoped: has_scoped,
                    trim: opts.style_trim.unwrap_or(false),
                    ..Default::default()
                },
                vapor,
                scope_id: Some(scope_id.clone()),
            };

            with_script_stack(&descriptor, || {
                let compile_result = type_projects
                    .for_descriptor(&descriptor, std::path::Path::new(&file.path))
                    .and_then(|type_project| {
                        super::codegen_options::with_sfc_options(
                            whitespace,
                            opts.vapor_indexed_if,
                            || {
                                mode.compile(CompileCall {
                                    descriptor: &descriptor,
                                    options: compile_opts,
                                    template_syntax,
                                    custom_elements: custom_elements.clone(),
                                    // A requested map is the compiler's structured SFC module map.
                                    codegen_options: sfc_codegen_options(
                                        include_source_map,
                                        opts.runtime_module_name.as_deref(),
                                        opts.runtime_global_name.as_deref(),
                                    ),
                                    script_output,
                                    experimentals: experimentals.sfc_options(),
                                    nuxt_page_meta: opts.nuxt_page_meta.unwrap_or(false),
                                    project: type_project.as_deref(),
                                })
                                .map(|(result, paths)| {
                                    (
                                        type_project.track(result),
                                        type_project_to_napi(&type_project),
                                        paths,
                                    )
                                })
                            },
                        )
                    });

                match compile_result {
                    Ok((result, type_project, paths)) => {
                        success_count.fetch_add(1, Ordering::Relaxed);
                        // Empty diagnostic vectors are the common case; skip the
                        // per-element map/collect (and the empty-array boundary
                        // crossing) when there is nothing to report.
                        let error_details =
                            error_details(&file.source, Some(&descriptor), &result.errors);
                        let errors = if result.errors.is_empty() {
                            vec![]
                        } else {
                            result
                                .errors
                                .into_iter()
                                .map(|e| e.message.into())
                                .collect()
                        };
                        let warnings = if result.warnings.is_empty() {
                            vec![]
                        } else {
                            result
                                .warnings
                                .into_iter()
                                .map(|e| e.message.into())
                                .collect()
                        };
                        let macro_artifacts = if include_macro_artifacts {
                            macro_artifacts_to_napi(result.macro_artifacts)
                        } else {
                            vec![]
                        };
                        // The emitter is the last stop before the bundler, so the
                        // code crossing this boundary must already be plain
                        // JavaScript — the JS plugin no longer re-strips it.
                        // `is_ts` callers opted out: they asked for TypeScript in
                        // the output and strip it themselves.
                        // Same reason as `module_shape`: the map is carried
                        // through the strip to describe the post-strip bytes the
                        // bundler receives (#3399).
                        let (code, shape, map) =
                            finalize_module_output_with_map(result.code, is_ts, result.map);
                        let code: String = code.into();
                        let module_shape = shape.map(ModuleShapeNapi::from);
                        let map = map.and_then(|map| serde_json::to_string(&map).ok());
                        M::row(
                            BatchFileResultNapi {
                                path: file.path,
                                module_shape,
                                type_project,
                                code,
                                map,
                                css: result.css.map(Into::into),
                                scope_id: scope_id.into(),
                                has_scoped,
                                errors,
                                error_details,
                                warnings,
                                template_hash,
                                style_hash,
                                script_hash,
                                styles,
                                custom_blocks,
                                macro_artifacts,
                                dependencies: dependencies_to_napi(result.dependencies),
                            },
                            paths,
                        )
                    }
                    Err(error) => M::row(
                        BatchFileResultNapi {
                            path: file.path,
                            code: String::new(),
                            map: None,
                            css: None,
                            scope_id: scope_id.into(),
                            has_scoped,
                            error_details: error_details(
                                &file.source,
                                Some(&descriptor),
                                std::slice::from_ref(&error),
                            ),
                            errors: vec![error.message.into()],
                            warnings: vec![],
                            template_hash,
                            style_hash,
                            script_hash,
                            styles,
                            custom_blocks,
                            macro_artifacts: vec![],
                            dependencies: None,
                            module_shape: None,
                            type_project: None,
                        },
                        M::Paths::default(),
                    ),
                }
            })
        })
        .collect();

    let success = success_count.load(Ordering::Relaxed);

    Ok(M::batch(
        results,
        success as u32,
        (total_count - success) as u32,
        start.elapsed().as_secs_f64() * 1000.0,
    ))
}
