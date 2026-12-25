//! Template maps from the native emitter's own links.
//!
//! A map-requested SFC template compile records its links while the L2 DOM
//! emitter writes the render function, so it needs neither the shipped
//! parse and transform nor a second codegen pass to build a map. The links
//! are serialized by the compatibility document's own writer, so the map,
//! and the links a composing compile hands its Vue file, are the bytes that
//! pass produced.

use vize_atelier_core::codegen::document::{self, EmitDocument, SpanLink};
use vize_atelier_core::codegen::{CodegenResult, CodegenResultWithSections};
use vize_atelier_core::options::TemplateSyntaxMode;
use vize_compiler_emitter::targets::dom::artifact::{
    DomEmitOptions, EmitError, SurfacePreflight,
    emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax,
};
use vize_shared_lib::Allocator;

use super::stage_options::{
    SlotEmitPolicy, dom_compat_caps, l2_binding_table_for, l2_codegen_sections, l2_emit_options,
};
use crate::options::DomCompilerOptions;
use vize_atelier_core::options::{CodegenOptions, CustomElementMatcher};
use vize_shared_lib::profile;

/// Emit one DOM render module through L2 with its template map, built from
/// the links the emit recorded. A composing compile hands the links to its
/// scope, as the compatibility pass would, and reports an empty map.
#[expect(clippy::too_many_arguments, reason = "independent compile inputs")]
pub(super) fn emit_l2_with_recorded_map(
    allocator: &Allocator,
    source: &str,
    dialect: vize_shared_lib::config::VueVersion,
    template_syntax: TemplateSyntaxMode,
    options: &DomEmitOptions<'_>,
    policy: SlotEmitPolicy,
    filename: &str,
    preflight: Option<&mut dyn SurfacePreflight>,
) -> Result<CodegenResultWithSections, EmitError> {
    let SlotEmitPolicy {
        strict_slot_params,
        no_slotted,
        development,
    } = policy;
    let mut recorded = super::selection::noting_refusal(
        emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax(
            allocator,
            source,
            dom_compat_caps(dialect, options.prefix_identifiers),
            options,
            strict_slot_params,
            no_slotted,
            development,
            template_syntax,
            preflight,
            vize_shared_lib::profiler::active_profiler_is_enabled(),
        ),
    )?;
    if let Some(budget) = recorded.budget {
        super::stage_options::record_l2_budget(budget, None);
    }
    note_recorded_map();
    if document::composing() {
        recorded.merge_composed();
    }
    let emit = recorded.emit;
    let links = recorded.links.into_iter().map(core_link).collect();
    let doc = EmitDocument::from_parts(emit.code, links);
    let map = document::recorded_map(&doc, filename, source);
    Ok(CodegenResultWithSections {
        result: CodegenResult {
            code: doc.into_string(),
            preamble: emit.preamble,
            map: Some(map),
        },
        sections: Some(l2_codegen_sections(emit.sections)),
    })
}

/// A map-requested compile's try of the recorded lane.
pub(super) enum RecordedMap {
    /// L2 emitted the template, with its map.
    Emitted(CodegenResultWithSections),
    /// L2 declined the template; the compatibility generator emits it.
    Declined,
    /// The lane was not tried: the compile keeps its compatibility map.
    Skipped,
}

/// [`emit_l2_with_recorded_map`] from the compile's own options, as
/// [`super::stage_options::try_emit_l2`] emits without a map. An SFC's
/// fast path (`sfc_fast_path`) also needs a source it supports.
#[expect(clippy::too_many_arguments, reason = "independent compile inputs")]
#[inline(never)]
pub(super) fn try_recorded_map(
    allocator: &Allocator,
    source: &str,
    template_syntax: TemplateSyntaxMode,
    options: &DomCompilerOptions,
    codegen: &CodegenOptions,
    custom_elements: &CustomElementMatcher,
    (hoisted_scope_id, experimental_component_name): (Option<&str>, Option<&str>),
    policy: SlotEmitPolicy,
    sfc_fast_path: bool,
    preflight: &mut Option<&mut dyn SurfacePreflight>,
) -> RecordedMap {
    if compatibility_maps_forced()
        || (sfc_fast_path && !super::sfc::fast_path_supported_source(source))
    {
        return RecordedMap::Skipped;
    }
    let preflight = preflight
        .as_mut()
        .map(|preflight| &mut **preflight as &mut dyn SurfacePreflight);
    match emit_with_options(
        allocator,
        source,
        template_syntax,
        options,
        codegen,
        custom_elements,
        (hoisted_scope_id, experimental_component_name),
        policy,
        preflight,
    ) {
        Some(result) => RecordedMap::Emitted(result),
        None => RecordedMap::Declined,
    }
}

#[expect(clippy::too_many_arguments, reason = "independent compile inputs")]
fn emit_with_options(
    allocator: &Allocator,
    source: &str,
    template_syntax: TemplateSyntaxMode,
    options: &DomCompilerOptions,
    codegen: &CodegenOptions,
    custom_elements: &CustomElementMatcher,
    (hoisted_scope_id, experimental_component_name): (Option<&str>, Option<&str>),
    policy: SlotEmitPolicy,
    preflight: Option<&mut dyn SurfacePreflight>,
) -> Option<CodegenResultWithSections> {
    let binding_table = l2_binding_table_for(options);
    let emit_options = l2_emit_options(
        options,
        codegen,
        custom_elements,
        binding_table.as_ref(),
        hoisted_scope_id,
        experimental_component_name,
    )?;
    profile!(
        "atelier.dom.template.s2_codegen_recorded_map",
        emit_l2_with_recorded_map(
            allocator,
            source,
            options.dialect,
            template_syntax,
            &emit_options,
            policy,
            codegen.filename.as_str(),
            preflight,
        )
    )
    .ok()
}

/// Whether this thread's map-requested compiles keep the compatibility map
/// (the `legacy-differential` comparison's old side).
#[inline(always)]
fn compatibility_maps_forced() -> bool {
    #[cfg(feature = "legacy-differential")]
    {
        super::selection::differential::compatibility_maps_forced()
    }
    #[cfg(not(feature = "legacy-differential"))]
    {
        false
    }
}

/// The counter a map built from recorded links adds while the profiler is
/// enabled, beside the compile's one lane-selection counter.
pub(super) const RECORDED_MAP_COUNTER: &str = "atelier.dom.template.recorded_map";

fn note_recorded_map() {
    vize_shared_lib::profiler::with_active_profiler(|profiler| {
        if profiler.is_enabled() {
            profiler.record_counter_enabled(RECORDED_MAP_COUNTER, 1);
        }
    });
}

fn core_link(link: vize_compiler_emitter::write::SpanLink) -> SpanLink {
    SpanLink {
        generated: link.generated,
        authored: link.authored,
        name: link.name,
        segment: link.segment,
    }
}
