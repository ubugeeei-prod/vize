//! Demand-only editor facts carried through the existing descriptor analysis.

use super::analysis::{
    DescriptorAnalysisMode, DescriptorObservation, DescriptorTemplate,
    analyze_sfc_descriptor_resolved_impl,
};
use super::{SfcCroquisAnalysis, SfcCroquisOptions, SfcScriptParses};
use crate::SfcDescriptor;
use crate::script::TypeSourceSnapshot;
use vize_atelier_core::RootNode;
use vize_semantic::binding_occurrences::BindingOccurrences;
use vize_semantic::drawer::LintTemplate;

/// Analyze once and return a separate owned occurrence packet. Existing options,
/// Croquis public fields, snapshots, and diagnostics are unchanged.
#[doc(hidden)]
pub fn analyze_sfc_descriptor_with_occurrences(
    descriptor: &SfcDescriptor<'_>,
    root: Option<&RootNode<'_>>,
    options: SfcCroquisOptions,
) -> (SfcCroquisAnalysis, Option<BindingOccurrences>) {
    let allocator = oxc_allocator::Allocator::default();
    let scripts = SfcScriptParses::new(
        &allocator,
        descriptor,
        SfcScriptParses::compile_language,
        None,
    );
    analyze_sfc_descriptor_with_occurrences_and_template_reuse(&scripts, root, options, None)
}

/// Preserve the same occurrence relation while reusing demanded original
/// grammar owners. The reuse packet cannot seed or replace editor witnesses.
#[doc(hidden)]
pub fn analyze_sfc_descriptor_with_occurrences_and_template_reuse(
    scripts: &SfcScriptParses<'_, '_>,
    root: Option<&RootNode<'_>>,
    options: SfcCroquisOptions,
    reuse: Option<vize_semantic::drawer::TemplateSemanticReuse>,
) -> (SfcCroquisAnalysis, Option<BindingOccurrences>) {
    analyze_sfc_descriptor_with_occurrences_impl(scripts, root, options, reuse, None, None)
}

/// Capture authored reads while drawing the completed Davinci artifact.
#[doc(hidden)]
pub fn analyze_sfc_descriptor_with_lint_template_and_occurrences(
    scripts: &SfcScriptParses<'_, '_>,
    template: Option<LintTemplate<'_, '_>>,
    options: SfcCroquisOptions,
) -> (SfcCroquisAnalysis, Option<BindingOccurrences>) {
    analyze_sfc_descriptor_with_occurrences_impl(scripts, template, options, None, None, None)
}

/// Capture authored reads after imported macro types have been resolved.
/// `sources` shares one disk view across calls; `None` reads a fresh one.
#[doc(hidden)]
pub fn analyze_sfc_descriptor_with_lint_template_and_occurrences_resolved(
    scripts: &SfcScriptParses<'_, '_>,
    template: Option<LintTemplate<'_, '_>>,
    options: SfcCroquisOptions,
    filename: &str,
    sources: Option<&TypeSourceSnapshot>,
) -> (SfcCroquisAnalysis, Option<BindingOccurrences>) {
    analyze_sfc_descriptor_with_occurrences_impl(
        scripts,
        template,
        options,
        None,
        Some(filename),
        sources,
    )
}

fn analyze_sfc_descriptor_with_occurrences_impl(
    scripts: &SfcScriptParses<'_, '_>,
    template: Option<impl DescriptorTemplate>,
    options: SfcCroquisOptions,
    reuse: Option<vize_semantic::drawer::TemplateSemanticReuse>,
    resolve_filename: Option<&str>,
    sources: Option<&TypeSourceSnapshot>,
) -> (SfcCroquisAnalysis, Option<BindingOccurrences>) {
    let descriptor = scripts.descriptor();
    let mut packet = None;
    let mut analysis = analyze_sfc_descriptor_resolved_impl::<true>(
        scripts,
        template,
        options,
        DescriptorAnalysisMode {
            options_api: false,
            legacy_vue2: false,
            include_script_content: true,
        },
        resolve_filename,
        sources,
        DescriptorObservation {
            occurrences: Some(&mut packet),
            template_semantic_reuse: reuse,
            ..Default::default()
        },
    );
    if options.template_is_derived
        || descriptor
            .script_setup
            .as_ref()
            .is_some_and(|block| block.attrs.contains_key("generic"))
        || template.is_some_and(|template| {
            descriptor
                .template
                .as_ref()
                .is_none_or(|block| template.source() != block.content.as_ref())
        })
        || descriptor.script.as_ref().is_some_and(|block| {
            block.src.is_some()
                || block
                    .lang
                    .as_deref()
                    .is_some_and(|lang| !matches!(lang, "js" | "ts" | "jsx" | "tsx"))
        })
    {
        // Setup generic attributes have no identifier AST in the script view.
        packet = None;
    }
    let component_reads = !options.template_is_derived
        && options.analyzer_options.analyze_script
        && options.analyzer_options.analyze_template_scopes
        && options.analyzer_options.detect_undefined
        && descriptor.script_setup.as_ref().is_some_and(|block| {
            block.src.is_none()
                && !block.attrs.contains_key("generic")
                && block
                    .lang
                    .as_deref()
                    .is_none_or(|lang| matches!(lang, "js" | "ts" | "jsx" | "tsx"))
        })
        && descriptor.script.as_ref().is_none_or(|block| {
            block.src.is_none()
                && block
                    .lang
                    .as_deref()
                    .is_none_or(|lang| matches!(lang, "js" | "ts" | "jsx" | "tsx"))
        })
        && template.is_some_and(|template| {
            descriptor.template.as_ref().is_some_and(|block| {
                block.src.is_none()
                    && vize_ir_l1::container::lang::is_html_template(block.lang.as_deref())
                    && template.source() == block.content.as_ref()
            })
        });
    analysis
        .croquis
        .qualify_authored_component_reads(component_reads);
    (analysis, packet)
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod refusal_tests;
