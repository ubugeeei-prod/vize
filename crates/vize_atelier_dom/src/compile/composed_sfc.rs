//! The SFC template compile whose render map is composed into the component's.
//!
//! The SFC assembly composes the template's render map into the component's,
//! so the map must describe the module a compile without one emits: it is
//! additive and never selects another emitter. This compile is the plain one,
//! module and diagnostics included; the shipped transform and the
//! compatibility generator then run once more, composing, only to supply the
//! map. A compile without a map never reaches this file.

use super::custom_elements::compile_sfc_template_with_preflight_and_environment;
use super::for_alias_spans::locate_for_aliases;
use super::stage_options;
use crate::DomCompilerOptions;
use vize_atelier_core::{
    CompilerError,
    codegen::{
        CodegenResultWithSections, document::Composing,
        generate_with_sections_and_experimental_options_slot_scope_and_environment,
    },
    lane::transform_with_custom_elements_and_template_syntax_quirks_and_hoisted_scope_id,
    options::{
        CodegenExperimentalOptions, CodegenOptions, CustomElementMatcher, TemplateSyntaxMode,
    },
    parser::parse_with_options_custom_elements_and_template_syntax,
};
use vize_l0::dump::capture::StageCapture;
use vize_l0::{Allocator, String, profile, profiler::with_active_profiler};

/// [`compile_sfc_template_with_preflight_and_environment`] for a template
/// whose map the SFC assembly composes into the component's: the same module
/// and diagnostics, with a map that carries the links that composition needs.
#[doc(hidden)]
#[expect(
    clippy::too_many_arguments,
    reason = "existing SFC inputs and invocation-local validation"
)]
pub fn compile_composed_sfc_template_with_preflight_and_environment<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    options: DomCompilerOptions,
    template_syntax: TemplateSyntaxMode,
    hoisted_scope_id: Option<String>,
    custom_elements: CustomElementMatcher,
    codegen_options: CodegenOptions,
    codegen_experimental_options: CodegenExperimentalOptions,
    no_slotted: bool,
    preflight: Option<&mut dyn vize_l4::targets::dom::artifact::SurfacePreflight>,
    capture: Option<&mut StageCapture>,
    development: bool,
) -> (Vec<CompilerError>, CodegenResultWithSections) {
    let inputs = MapInputs {
        options: options.clone(),
        template_syntax,
        hoisted_scope_id: hoisted_scope_id.clone(),
        custom_elements: custom_elements.clone(),
        codegen_options: codegen_options.clone(),
        codegen_experimental_options: codegen_experimental_options.clone(),
        no_slotted,
        development,
    };
    let (errors, mut result) = compile_sfc_template_with_preflight_and_environment(
        allocator,
        source,
        options,
        template_syntax,
        hoisted_scope_id,
        custom_elements,
        codegen_options,
        codegen_experimental_options,
        no_slotted,
        preflight,
        capture,
        development,
    );
    if !result.result.code.is_empty()
        && let Some(composed) = composed_map(allocator, source, inputs)
    {
        compose_verified(&mut result, composed);
    }
    (errors, result)
}

/// What the map pass needs to compile the template again.
struct MapInputs {
    options: DomCompilerOptions,
    template_syntax: TemplateSyntaxMode,
    hoisted_scope_id: Option<String>,
    custom_elements: CustomElementMatcher,
    codegen_options: CodegenOptions,
    codegen_experimental_options: CodegenExperimentalOptions,
    no_slotted: bool,
    development: bool,
}

/// Parse, transform and generate `source` again, composing: the module the
/// compatibility generator emits, with its composed map. `None` without a
/// requested map, or when the parse stops the compile.
#[cold]
#[inline(never)]
fn composed_map<'a>(
    allocator: &'a Allocator,
    source: &'a str,
    inputs: MapInputs,
) -> Option<CodegenResultWithSections> {
    let codegen_opts = stage_options::codegen_options(&inputs.options, inputs.codegen_options);
    if !codegen_opts.source_map {
        return None;
    }
    let (mut root, errors) = profile!(
        "atelier.dom.template.parse_compat",
        parse_with_options_custom_elements_and_template_syntax(
            allocator,
            source,
            stage_options::parser_options(&inputs.options),
            inputs.custom_elements.clone(),
            inputs.template_syntax,
        )
    );
    if errors.iter().any(|error| !error.is_recoverable()) {
        return None;
    }
    // Park the summary on the allocator so it shares the allocator lifetime.
    let script_tables = inputs
        .options
        .script_tables
        .clone()
        .map(|tables| allocator.alloc_owned(tables));
    profile!(
        "atelier.dom.template.transform_compat",
        transform_with_custom_elements_and_template_syntax_quirks_and_hoisted_scope_id(
            allocator,
            &mut root,
            stage_options::transform_options(&inputs.options),
            script_tables,
            inputs.custom_elements,
            inputs.template_syntax.is_quirks(),
            inputs.hoisted_scope_id,
        )
    );
    locate_for_aliases(&mut root, source);
    let _composing = Composing::begin(source);
    Some(profile!(
        "atelier.dom.template.codegen_compat",
        generate_with_sections_and_experimental_options_slot_scope_and_environment(
            &root,
            codegen_opts,
            inputs.codegen_experimental_options,
            inputs.no_slotted,
            inputs.development,
        )
    ))
}

/// Carry `composed`'s map on `result` only when the compatibility generator
/// emits the same module. A disagreement keeps the plain map instead of
/// replacing the module.
fn compose_verified(result: &mut CodegenResultWithSections, composed: CodegenResultWithSections) {
    let same = result.result.preamble == composed.result.preamble
        && result.result.code == composed.result.code
        && result.sections == composed.sections;
    if same {
        result.result.map = composed.result.map;
    } else {
        with_active_profiler(|profiler| {
            if profiler.is_enabled() {
                profiler.record_counter_enabled("l2.dom.source_map.unmapped", 1);
            }
        });
    }
}
