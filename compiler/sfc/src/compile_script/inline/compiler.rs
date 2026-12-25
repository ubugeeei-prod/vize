//! Core inline script compilation logic.
//!
//! Contains the main `compile_script_setup_inline` function that handles
//! compilation of `<script setup>` with inline template mode.

mod await_transform;
mod body;
mod component_output;
mod hoist;
mod model;
mod parser;
mod preamble;
mod props;
mod render;
mod setup_emit;
mod trace;

use std::borrow::Cow;

use vize_carton::string_builder::TextBuf;
use vize_carton::{String, ToCompactString, profile};

use crate::script::ScriptCompileContext;
use crate::types::{CssModuleMapping, SfcError};

use super::super::artifacts::erase_artifact_macro_statements_traced;
use super::super::function_mode::contains_top_level_await;
use super::super::lazy_hydration::transform_lazy_hydration_macros;
use super::super::props::{
    extract_with_defaults_values, validate_macro_scope_references, validate_model_names,
    validate_props_destructure_default_types,
};
use super::super::runtime_imports::RuntimeModule;
use super::super::statement_sections::extract_script_sections_from_program_with_options;
use super::super::{ScriptCompileResult, TemplateParts};
use body::compile_script_setup_inline_body;
use parser::parse_script_content;
pub(crate) use props::build_user_props_decl;
use render::build_vapor_render_alias;
use trace::traced_sections;
pub(crate) use trace::{SetupTrace, TemplateTrace};

/// Compile script setup with inline template (Vue's inline template mode)
#[expect(clippy::too_many_arguments, reason = "independent compile inputs")]
pub fn compile_script_setup_inline(
    content: &str,
    component_name: &str,
    is_ts: bool,
    source_is_ts: bool,
    is_vapor: bool,
    template: TemplateParts<'_>,
    normal_script_content: Option<&str>,
    css_vars: &[Cow<'_, str>],
    scope_id: &str,
    filename: Option<&str>,
) -> Result<ScriptCompileResult, SfcError> {
    let source = content;
    let transformed = transform_lazy_hydration_macros(content);
    let content = transformed
        .as_ref()
        .map(|result| result.code.as_str())
        .unwrap_or(content);
    let erased_content = erase_artifact_macro_statements_traced(content, false);
    let content = erased_content
        .as_ref()
        .map(|(content, _)| content.as_str())
        .unwrap_or(content);
    let (mut ctx, facts) =
        build_script_setup_context(content, normal_script_content, filename, source_is_ts);
    if facts.duplicate_model_name.is_some() {
        let mut runs = crate::module_map::Runs::identity(source.len());
        if let Some(lazy) = &transformed {
            runs = lazy.runs.compose(&runs);
        }
        if let Some((_, erased_runs)) = &erased_content {
            runs = erased_runs.compose(&runs);
        }
        validate_model_names(&facts, 0, source, Some(&runs))?;
    }
    let mut result = compile_script_setup_inline_with_context(
        &mut ctx,
        crate::types::PropsDestructure::True,
        content,
        None,
        component_name,
        is_ts,
        source_is_ts,
        is_vapor,
        template,
        normal_script_content,
        css_vars,
        &[],
        &[],
        scope_id,
        scope_id,
        scope_id.ends_with(".art.vue"),
        false,
        &RuntimeModule::new("vue"),
        None,
    )?;
    if let Some(transformed) = transformed {
        let mut code = transformed.preamble;
        code.push_str(&result.code);
        result.code = code;
    }
    Ok(result)
}

#[expect(clippy::too_many_arguments, reason = "independent compile inputs")]
pub(crate) fn compile_script_setup_inline_with_context(
    ctx: &mut ScriptCompileContext,
    props_destructure: crate::types::PropsDestructure,
    content: &str,
    setup_program: Option<&oxc_ast::ast::Program<'_>>,
    component_name: &str,
    is_ts: bool,
    source_is_ts: bool,
    is_vapor: bool,
    template: TemplateParts<'_>,
    normal_script_content: Option<&str>,
    css_vars: &[Cow<'_, str>],
    css_modules: &[CssModuleMapping],
    setup_css_module_names: &[String],
    scope_id: &str,
    css_vars_id: &str,
    preserve_runtime_erased_macros: bool,
    is_prod: bool,
    runtime: &RuntimeModule<'_>,
    mut trace: Option<&mut SetupTrace>,
) -> Result<ScriptCompileResult, SfcError> {
    // Extract user imports and setup lines from script content once; await detection
    // and output assembly share the same split. `setup_program` (when provided
    // by the parse-once pipeline) skips re-parsing `content` here.
    let (user_imports, setup_lines, ts_declarations) = profile!(
        "atelier.script_inline.parse_sections",
        if props_destructure == crate::types::PropsDestructure::False {
            let mut section_trace = super::super::statement_sections::SectionTrace::default();
            let sections = super::super::statement_sections::extract_nonreactive_props_sections(
                content,
                is_ts,
                setup_program,
                preserve_runtime_erased_macros,
                trace.as_ref().map(|_| &mut section_trace),
            )
            .ok_or_else(|| SfcError {
                message: "Unable to retain props destructure source.".into(),
                code: Some("SCRIPT_SETUP_SOURCE".into()),
                loc: None,
            })?;
            if let Some(trace) = trace.as_deref_mut() {
                trace.record_sections(section_trace, &sections.1);
            }
            sections
        } else {
            match trace.as_deref_mut() {
                // A source-map compile cuts the same sections with their provenance;
                // when the AST path does not apply, nothing is attributed.
                Some(trace) => {
                    let traced = setup_program
                        .filter(|_| preserve_runtime_erased_macros)
                        .and_then(|program| traced_sections(content, is_ts, Some(program), true))
                        .or_else(|| traced_sections(content, is_ts, setup_program, false));
                    match traced {
                        Some((sections, section_trace)) => {
                            trace.record_sections(section_trace, &sections.1);
                            sections
                        }
                        None => parse_script_content(content, is_ts, setup_program),
                    }
                }
                None if preserve_runtime_erased_macros => setup_program
                    .and_then(|program| {
                        extract_script_sections_from_program_with_options(
                            program, content, is_ts, true,
                        )
                    })
                    .unwrap_or_else(|| parse_script_content(content, is_ts, setup_program)),
                None => parse_script_content(content, is_ts, setup_program),
            }
        }
    );
    let setup_code: String = setup_lines.join("\n").into();

    // Assembled in the heap buffer that becomes the returned code.
    let mut output = TextBuf::with_capacity(4096);

    // Store normal script content to add AFTER TypeScript transformation
    // This preserves type definitions that would otherwise be stripped
    let preserved_normal_script = normal_script_content
        .filter(|s| !s.is_empty())
        .map(|s| s.to_compact_string());

    let with_defaults_values = ctx
        .macros
        .with_defaults
        .as_ref()
        .map(|with_defaults| extract_with_defaults_values(&with_defaults.args));

    // Check if we need mergeDefaults import (dynamic withDefaults expression or
    // props destructure with defaults).
    // For type-based props (defineProps<{...}>()), defaults are inlined into the prop definitions
    // so mergeDefaults is NOT needed. Only runtime-based props (defineProps([...])) need it.
    let has_props_destructure = ctx.macros.props_destructure.is_some();
    let has_type_based_props = ctx
        .macros
        .define_props
        .as_ref()
        .is_some_and(|p| p.type_args.is_some());
    let needs_merge_defaults = with_defaults_values
        .as_ref()
        .is_some_and(|defaults| defaults.runtime_expression.is_some())
        || (has_props_destructure
            && !has_type_based_props
            && ctx
                .macros
                .props_destructure
                .as_ref()
                .map(|d| d.bindings.values().any(|b| b.default.is_some()))
                .unwrap_or(false));

    if setup_program.is_none() {
        validate_macro_scope_references(ctx, 0, content)?;
    }
    validate_props_destructure_default_types(ctx, 0, content)?;

    let has_define_model = !ctx.macros.define_models.is_empty();
    // `mergeModels` is needed when defineModel coexists with a user-declared
    // defineProps (to merge props) or defineEmits (to merge emits).
    let needs_merge_models = has_define_model
        && (ctx.macros.define_props.is_some() || ctx.macros.define_emits.is_some());
    let has_define_slots = ctx.macros.define_slots.is_some();
    let needs_vapor_setup_context = is_vapor && is_prod && !template.render_fn.is_empty();
    let vapor_render_alias = (is_vapor && !template.render_fn.is_empty())
        .then(|| build_vapor_render_alias(content, normal_script_content, template.render_fn));

    // withAsyncContext import comes first if needed
    let is_async = contains_top_level_await(&setup_code, source_is_ts);
    if is_async {
        if is_vapor {
            if needs_vapor_setup_context {
                runtime.push_import(&mut output, "withAsyncContext as _withAsyncContext, defineVaporComponent as _defineVaporComponent, getCurrentInstance as _getCurrentInstance, proxyRefs as _proxyRefs");
            } else {
                runtime.push_import(&mut output, "withAsyncContext as _withAsyncContext, defineVaporComponent as _defineVaporComponent");
            }
        } else if is_ts {
            runtime.push_import(
                &mut output,
                "withAsyncContext as _withAsyncContext, defineComponent as _defineComponent",
            );
        } else {
            runtime.push_import(&mut output, "withAsyncContext as _withAsyncContext");
        }
    }

    compile_script_setup_inline_body(
        ctx,
        component_name,
        is_ts,
        source_is_ts,
        is_vapor,
        template,
        css_vars,
        css_modules,
        setup_css_module_names,
        scope_id,
        css_vars_id,
        is_prod,
        user_imports,
        ts_declarations,
        setup_code,
        output,
        preserved_normal_script,
        needs_merge_defaults,
        with_defaults_values,
        has_define_model,
        needs_merge_models,
        has_define_slots,
        needs_vapor_setup_context,
        vapor_render_alias,
        is_async,
        runtime,
        trace,
    )
}

fn build_script_setup_context(
    content: &str,
    normal_script_content: Option<&str>,
    filename: Option<&str>,
    source_is_ts: bool,
) -> (ScriptCompileContext, crate::script::ScriptAnalysisFacts) {
    let mut ctx = profile!(
        "atelier.script_inline.context.new",
        ScriptCompileContext::new(content)
    );

    // Merge type definitions from normal <script> block so that
    // defineProps<TypeRef>() can resolve types defined there.
    if let Some(normal_src) = normal_script_content
        && !normal_src.is_empty()
    {
        profile!(
            "atelier.script_inline.collect_normal_types",
            ctx.collect_types_from(normal_src)
        );
    }
    if let Some(path) = filename {
        profile!(
            "atelier.script_inline.collect_setup_import_types",
            ctx.collect_imported_types_from_path(content, path, source_is_ts)
        );
        if let Some(normal_src) = normal_script_content
            && !normal_src.is_empty()
        {
            profile!(
                "atelier.script_inline.collect_normal_import_types",
                ctx.collect_imported_types_from_path(normal_src, path, source_is_ts)
            );
        }
    }
    let facts = profile!(
        "atelier.script_inline.context.analyze",
        ctx.analyze_checked(crate::types::PropsDestructure::True)
    );
    (ctx, facts)
}
