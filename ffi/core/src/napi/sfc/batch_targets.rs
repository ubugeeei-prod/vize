//! One native call that compiles each SFC of a batch for several targets.
//!
//! A build whose client and SSR environments both compile a file used to make
//! one batch call per environment. Each call is its own type-resolution batch,
//! so the TypeScript project was selected and every imported type module was
//! read and resolved once per environment. Here each file is parsed once, its
//! project is selected once and its hashes and blocks are taken once, and every
//! target compiles inside one type-resolution batch, so the targets walk one
//! imported-type graph.
//!
//! The targets differ only in `ssr`, `vapor` and `inlineTemplate`; every other
//! option holds for the whole call. The compiler analyzes each file once for
//! all of its targets and emits per target. Each target's result is the result
//! a separate `compileSfcBatchWithResults` call with that target's options
//! returns, field for field, with one exception: a later target leaves out
//! `dependencies` that are the first target's (see `dependenciesShared`).

use napi::{Env, Result, Status, bindgen_prelude::Object};
use napi_derive::napi;
use rayon::prelude::{IntoParallelIterator, ParallelIterator};
use std::time::Instant;
use vize_compiler_sfc::{SfcCompileTarget, SfcScriptOutputMode};

use super::batch_helpers::{SfcOutputShape, sfc_output_shape};
use super::batch_products::{OwnedProducts, SharedProducts};
use super::batch_target_products::TargetProducts;
use super::vue_version::resolve_sfc_vue_version;
use super::{
    experimentals::ExperimentalTemplateOptions,
    thread_pool::BatchThreadPool,
    types::{
        BatchCompileOptionsNapi, BatchCompileResultWithFilesNapi, BatchFileInputNapi,
        BatchFileResultNapi,
    },
};
mod file;

use crate::template_syntax::resolve_template_syntax;
use crate::whitespace::{ResolvedWhitespace, resolve_whitespace};

/// What one target of a multi-target batch sets. An omitted field keeps the
/// value of the call's options.
#[napi(object)]
#[derive(Default)]
pub struct BatchCompileTargetNapi {
    pub ssr: Option<bool>,
    pub vapor: Option<bool>,
    /// Inline the render function into `setup()` and keep the ES module.
    pub inline_template: Option<bool>,
}

#[napi(object)]
pub struct BatchCompileTargetsResultNapi {
    /// One result per target, in target order. Each lists the files in input
    /// order, and its `timeMs` is the time of the whole call.
    pub targets: Vec<BatchCompileResultWithFilesNapi>,
    /// Per file, in input order: whether every later target compiled the
    /// first target's `dependencies` and so leaves them out. A component typed
    /// through a barrel depends on every module of it, so the list would
    /// otherwise cross the boundary once per target.
    pub dependencies_shared: Vec<bool>,
    pub time_ms: f64,
}

#[napi(
    js_name = "compileSfcBatchForTargets",
    ts_return_type = "BatchCompileTargetsResultNapi"
)]
pub fn compile_sfc_batch_for_targets_napi<'env>(
    env: &'env Env,
    files: Vec<BatchFileInputNapi>,
    options: Option<BatchCompileOptionsNapi>,
    targets: Vec<BatchCompileTargetNapi>,
) -> Result<Object<'env>> {
    let share = super::batch_boundary::shares_dependency_arrays(options.as_ref());
    let packet = vize_compiler_sfc::with_batch_dependency_names(files.len(), |names| {
        compile_sfc_batch_for_target_products(files, options, targets, SharedProducts(names))
    })?;
    super::batch_boundary::with_shared_targets(env, packet, share)
}

/// Compile each file for every target into owned Rust products before JavaScript conversion.
pub fn compile_sfc_batch_for_targets(
    files: Vec<BatchFileInputNapi>,
    options: Option<BatchCompileOptionsNapi>,
    targets: Vec<BatchCompileTargetNapi>,
) -> Result<BatchCompileTargetsResultNapi> {
    compile_sfc_batch_for_target_products(files, options, targets, OwnedProducts)
}

/// Select owned or call-scoped dependency products without changing target work.
pub(super) fn compile_sfc_batch_for_target_products<M: TargetProducts>(
    files: Vec<BatchFileInputNapi>,
    options: Option<BatchCompileOptionsNapi>,
    targets: Vec<BatchCompileTargetNapi>,
    mode: M,
) -> Result<M::Targets> {
    let opts = options.unwrap_or_default();
    if targets.is_empty() {
        return Err(napi::Error::new(
            Status::InvalidArg,
            "compileSfcBatchForTargets needs at least one target",
        ));
    }
    let vue_version = resolve_sfc_vue_version(opts.vue_version.as_deref())?;
    BatchThreadPool::new(opts.threads)?
        .install(|| compile_for_targets(files, &opts, &targets, vue_version, &mode))
}

/// The options every file and target of the call share, resolved once.
struct Shared<'a> {
    props_destructure: vize_compiler_sfc::PropsDestructure,
    opts: &'a BatchCompileOptionsNapi,
    vue_version: vize_shared_lib::config::VueVersion,
    type_projects: vize::type_projects::ImportedTypeProjects,
    directive_contracts: vize_shared_lib::config::DirectiveContracts,
    custom_elements: vize_atelier_core::options::CustomElementMatcher,
    experimentals: ExperimentalTemplateOptions,
    template_syntax: vize_atelier_core::TemplateSyntaxMode,
    whitespace: ResolvedWhitespace,
    is_ts: bool,
    /// The call's output shape; a target chooses only its script output.
    shape: SfcOutputShape,
}

fn compile_for_targets<M: TargetProducts>(
    files: Vec<BatchFileInputNapi>,
    opts: &BatchCompileOptionsNapi,
    targets: &[BatchCompileTargetNapi],
    vue_version: vize_shared_lib::config::VueVersion,
    mode: &M,
) -> Result<M::Targets> {
    let shared = Shared {
        props_destructure: super::props_destructure::resolve(opts.props_destructure.as_ref())?,
        opts,
        vue_version,
        type_projects: vize::type_projects::ImportedTypeProjects::new(
            opts.type_resolution_fallback_tsconfig.as_deref(),
        ),
        directive_contracts: crate::napi::plugin_plan::compile_directives(
            opts.plugin_plan.as_deref(),
        )?,
        custom_elements: vize_atelier_core::options::CustomElementMatcher::from_patterns(
            crate::types::custom_element_patterns(opts.custom_elements.as_deref()),
        ),
        experimentals: ExperimentalTemplateOptions::from_batch(opts),
        template_syntax: resolve_template_syntax(opts.template_syntax.as_deref())
            .map_err(|message| napi::Error::new(Status::InvalidArg, message))?,
        whitespace: resolve_whitespace(opts.whitespace.as_deref())
            .map_err(|message| napi::Error::new(Status::InvalidArg, message))?,
        is_ts: opts.is_ts.unwrap_or(false),
        shape: sfc_output_shape(opts.mode.as_deref(), opts.inline_template, opts.is_prod),
    };
    let targets: Vec<SfcCompileTarget> = targets
        .iter()
        .map(|target| SfcCompileTarget {
            ssr: target.ssr.or(opts.ssr).unwrap_or(false),
            vapor: target.vapor.or(opts.vapor).unwrap_or(false),
            script_output: if sfc_output_shape(
                opts.mode.as_deref(),
                target.inline_template.or(opts.inline_template),
                opts.is_prod,
            )
            .inline_render
            {
                SfcScriptOutputMode::InlineTemplate
            } else {
                SfcScriptOutputMode::SeparateTemplate
            },
        })
        .collect();
    let total_count = files.len();
    let start = Instant::now();
    // One stability window for every target: they share one imported-type
    // graph. The named guard must stay alive until the parallel map has joined.
    #[deny(let_underscore_drop)]
    let _type_resolution_batch = vize_compiler_sfc::join_type_resolution_batch();
    let rows: Vec<(Vec<(M::Row, bool)>, bool)> = files
        .into_par_iter()
        .map(|file| file::compile_file_for_targets(file, &shared, &targets, mode))
        .collect();
    let time_ms = start.elapsed().as_secs_f64() * 1000.0;

    let mut per_target: Vec<M::Batch> = targets
        .iter()
        .map(|_| M::batch(Vec::with_capacity(total_count), 0, 0, time_ms))
        .collect();
    let mut dependencies_shared = Vec::with_capacity(total_count);
    for (row, shared) in rows {
        dependencies_shared.push(shared);
        for (target, (result, compiled)) in per_target.iter_mut().zip(row) {
            M::push_row(target, result, compiled);
        }
    }
    Ok(M::targets(per_target, dependencies_shared, time_ms))
}

/// Drop each later target's `dependencies` when they are the first target's,
/// but only when every later target's are, and say whether it did. A later
/// result without a list (a failed compile) is not one that shares it.
pub(super) fn leave_out_shared_dependencies(row: &mut [(BatchFileResultNapi, bool)]) -> bool {
    let Some(((first, _), later)) = row.split_first_mut() else {
        return false;
    };
    if later.is_empty()
        || first.dependencies.is_none()
        || later
            .iter()
            .any(|(result, _)| result.dependencies != first.dependencies)
    {
        return false;
    }
    for (result, _) in later {
        result.dependencies = None;
    }
    true
}
