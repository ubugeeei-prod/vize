//! Per-file compilation shared by owned Rust and native target products.

use vize_compiler_sfc::{
    ScriptCompileOptions, SfcCompileOptions, SfcCompileTarget, SfcDescriptor, SfcParseOptions,
    StyleCompileOptions, TemplateCompileOptions, module_shape::finalize_module_output_with_map,
    parse_sfc,
};
use vize_shared_lib::cstr;

use super::super::batch_target_products::{TargetProducts, TargetsCompileCall};
use super::super::codegen_options::sfc_codegen_options;
use super::super::error_details::error_details;
use super::super::types::{
    BatchCompileOptionsNapi, BatchFileInputNapi, BatchFileResultNapi, ModuleShapeNapi,
    SfcErrorDetailNapi, custom_blocks_to_napi, dependencies_to_napi, macro_artifacts_to_napi,
    style_blocks_to_napi, type_project_to_napi,
};
use super::Shared;

/// The parts of a file's result every target reports alike.
struct FileFacts {
    path: String,
    scope_id: vize_shared_lib::String,
    has_scoped: bool,
    template_hash: Option<String>,
    style_hash: Option<String>,
    script_hash: Option<String>,
}

impl FileFacts {
    fn failure(
        &self,
        message: String,
        details: Option<Vec<SfcErrorDetailNapi>>,
        descriptor: Option<&SfcDescriptor>,
        opts: &BatchCompileOptionsNapi,
    ) -> BatchFileResultNapi {
        BatchFileResultNapi {
            path: self.path.clone(),
            code: String::new(),
            map: None,
            css: None,
            scope_id: self.scope_id.as_str().into(),
            has_scoped: self.has_scoped,
            errors: vec![message],
            error_details: details,
            warnings: vec![],
            template_hash: self.template_hash.clone(),
            style_hash: self.style_hash.clone(),
            script_hash: self.script_hash.clone(),
            styles: block_payload(descriptor, opts.include_styles, |d| {
                style_blocks_to_napi(&d.styles)
            }),
            custom_blocks: block_payload(descriptor, opts.include_custom_blocks, |d| {
                custom_blocks_to_napi(&d.custom_blocks)
            }),
            macro_artifacts: vec![],
            dependencies: None,
            module_shape: None,
            type_project: None,
        }
    }
}

fn block_payload<T>(
    descriptor: Option<&SfcDescriptor>,
    include: Option<bool>,
    payload: impl FnOnce(&SfcDescriptor) -> Vec<T>,
) -> Vec<T> {
    match descriptor {
        Some(descriptor) if include.unwrap_or(false) => payload(descriptor),
        _ => vec![],
    }
}

/// Each target's result for `file`, and whether the later targets leave out
/// the first target's `dependencies`.
pub(super) fn compile_file_for_targets<M: TargetProducts>(
    file: BatchFileInputNapi,
    shared: &Shared<'_>,
    targets: &[SfcCompileTarget],
    mode: &M,
) -> (Vec<(M::Row, bool)>, bool) {
    let opts = shared.opts;
    let scope_id: vize_shared_lib::String = file.scope_id.as_deref().map_or_else(
        || vize_compiler_sfc::generate_bundler_scope_id(&file.path, None, false, None),
        Into::into,
    );
    let filename: vize_shared_lib::CompactString = file.path.as_str().into();
    let mut facts = FileFacts {
        path: file.path,
        scope_id,
        has_scoped: false,
        template_hash: None,
        style_hash: None,
        script_hash: None,
    };
    let descriptor = match parse_sfc(
        &file.source,
        SfcParseOptions {
            filename: filename.clone(),
            ..Default::default()
        },
    ) {
        Ok(descriptor) => descriptor,
        Err(error) => {
            let details = error_details(&file.source, None, std::slice::from_ref(&error));
            let message: String = error.message.into();
            let row = targets
                .iter()
                .map(|_| {
                    (
                        M::row(
                            facts.failure(message.clone(), details.clone(), None, opts),
                            M::Paths::default(),
                        ),
                        false,
                    )
                })
                .collect();
            return (row, false);
        }
    };
    if opts.include_hashes.unwrap_or(false) {
        facts.template_hash = descriptor.template_hash().map(Into::into);
        facts.style_hash = descriptor.style_hash().map(Into::into);
        facts.script_hash = descriptor.script_hash().map(Into::into);
    }
    facts.has_scoped = descriptor.styles.iter().any(|s| s.scoped);
    let type_project = match shared
        .type_projects
        .for_descriptor(&descriptor, std::path::Path::new(&facts.path))
    {
        Ok(type_project) => type_project,
        Err(error) => {
            let message: String = error.message.into();
            let row = targets
                .iter()
                .map(|_| {
                    (
                        M::row(
                            facts.failure(message.clone(), None, Some(&descriptor), opts),
                            M::Paths::default(),
                        ),
                        false,
                    )
                })
                .collect();
            return (row, false);
        }
    };
    let (compiled, paths) = super::super::codegen_options::with_sfc_options(
        shared.whitespace,
        opts.vapor_indexed_if,
        || {
            mode.compile_targets(TargetsCompileCall {
                descriptor: &descriptor,
                options: &call_compile_options(shared, &facts, &filename),
                targets,
                template_syntax: shared.template_syntax,
                custom_elements: &shared.custom_elements,
                // A requested map is the compiler's structured SFC module map.
                codegen_options: &sfc_codegen_options(
                    opts.include_source_map.unwrap_or(false),
                    opts.runtime_module_name.as_deref(),
                    opts.runtime_global_name.as_deref(),
                ),
                experimentals: &shared.experimentals.sfc_options(),
                nuxt_page_meta: opts.nuxt_page_meta.unwrap_or(false),
                project: type_project.as_deref(),
            })
        },
    );
    let analyzed_once = compiled.dependencies_shared;
    let mut paths = paths.into_iter().flatten();
    let mut row: Vec<(M::Row, bool)> = compiled
        .results
        .into_iter()
        .enumerate()
        .map(|(index, compiled)| {
            let paths = paths.next().unwrap_or_default();
            match compiled {
                Ok(result) => {
                    // A later target compiled the first target's list and
                    // leaves it out, so the project is recorded in the first.
                    let result = if analyzed_once && index > 0 {
                        result
                    } else {
                        type_project.track(result)
                    };
                    let (code, shape, map) =
                        finalize_module_output_with_map(result.code, shared.is_ts, result.map);
                    let file_result = BatchFileResultNapi {
                        path: facts.path.clone(),
                        module_shape: shape.map(ModuleShapeNapi::from),
                        type_project: type_project_to_napi(&type_project),
                        code: code.into(),
                        map: map.and_then(|map| serde_json::to_string(&map).ok()),
                        css: result.css.map(Into::into),
                        scope_id: facts.scope_id.as_str().into(),
                        has_scoped: facts.has_scoped,
                        error_details: error_details(
                            &file.source,
                            Some(&descriptor),
                            &result.errors,
                        ),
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
                        template_hash: facts.template_hash.clone(),
                        style_hash: facts.style_hash.clone(),
                        script_hash: facts.script_hash.clone(),
                        styles: block_payload(Some(&descriptor), opts.include_styles, |d| {
                            style_blocks_to_napi(&d.styles)
                        }),
                        custom_blocks: block_payload(
                            Some(&descriptor),
                            opts.include_custom_blocks,
                            |d| custom_blocks_to_napi(&d.custom_blocks),
                        ),
                        macro_artifacts: if opts.include_macro_artifacts.unwrap_or(false) {
                            macro_artifacts_to_napi(result.macro_artifacts)
                        } else {
                            vec![]
                        },
                        dependencies: dependencies_to_napi(result.dependencies),
                    };
                    (M::row(file_result, paths), true)
                }
                Err(error) => {
                    let details = error_details(
                        &file.source,
                        Some(&descriptor),
                        std::slice::from_ref(&error),
                    );
                    (
                        M::row(
                            facts.failure(error.message.into(), details, Some(&descriptor), opts),
                            M::Paths::default(),
                        ),
                        false,
                    )
                }
            }
        })
        .collect();
    let dependencies_shared = if analyzed_once {
        row.len() > 1
            && row
                .first()
                .is_some_and(|(first, _)| M::has_dependencies(first))
    } else {
        M::leave_out_shared_dependencies(&mut row)
    };
    (row, dependencies_shared)
}

/// The options `compileSfcBatchWithResults` builds for one file; each target
/// sets its own `ssr` and `vapor`.
fn call_compile_options(
    shared: &Shared<'_>,
    facts: &FileFacts,
    filename: &vize_shared_lib::CompactString,
) -> SfcCompileOptions {
    let opts = shared.opts;
    let mut dom_options = shared.experimentals.dom_options();
    dom_options.directive_contracts = shared.directive_contracts.clone();
    let scope_id = &facts.scope_id;
    dom_options.scope_id = facts.has_scoped.then(|| cstr!("data-v-{scope_id}"));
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
    // `parse.filename` is left empty, as in `compileSfcBatchWithResults`:
    // compile falls back to `script.id`, which carries the same value.
    SfcCompileOptions {
        parse: SfcParseOptions::default(),
        script: ScriptCompileOptions {
            props_destructure: shared.props_destructure,
            id: Some(filename.clone()),
            inline_template: shared.shape.standalone,
            is_ts: shared.is_ts,
            ..Default::default()
        },
        template: TemplateCompileOptions {
            scoped: facts.has_scoped,
            is_ts: shared.is_ts,
            is_prod: shared.shape.is_prod,
            custom_renderer: opts.custom_renderer.unwrap_or(false),
            dialect: shared.vue_version,
            compiler_options: Some(dom_options),
            ..Default::default()
        },
        style: StyleCompileOptions {
            id: filename.clone(),
            scoped: facts.has_scoped,
            trim: opts.style_trim.unwrap_or(false),
            ..Default::default()
        },
        vapor: false,
        scope_id: Some(facts.scope_id.clone()),
    }
}
