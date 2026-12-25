//! Template virtual documents are the checker’s L4 virtual TypeScript.
//!
//! Normal `.vue` files, art variants, and standalone HTML all publish that
//! document. Mappings are SFC-absolute or fragment-absolute. Nothing here
//! calls `parse_sfc`.

use vize_ast::RootNode;
use vize_compiler_sfc::SfcDescriptor;
use vize_compiler_sfc::croquis::{
    SfcCroquisOptions, analyze_sfc_descriptor_with_context, analyze_sfc_descriptor_with_occurrences,
};
use vize_semantic::{Analyzer, AnalyzerOptions, drawer::TemplateSemanticReuse};
use vize_shared_lib::cstr;
use vize_typechecker::virtual_ts::{
    GenericParameters, VirtualTsOptions, generate_virtual_ts_with_generic,
};

use super::super::{VirtualDocument, VirtualLanguage};

pub(super) fn template_document(
    descriptor: &SfcDescriptor<'_>,
    root: &RootNode<'_>,
    template_offset: u32,
    base_uri: &str,
    source: Option<&str>,
) -> (
    VirtualDocument,
    Option<super::occurrences::PhysicalOccurrences>,
) {
    let mut options = SfcCroquisOptions::lint_demand();
    options.analyzer_options.collect_template_expressions = true;
    let (analysis, packet) = if source.is_some() {
        analyze_sfc_descriptor_with_occurrences(descriptor, Some(root), options)
    } else {
        (
            analyze_sfc_descriptor_with_context(descriptor, Some(root), options),
            None,
        )
    };
    let packet = source.zip(packet).and_then(|(source, packet)| {
        super::occurrences::PhysicalOccurrences::from_sfc(packet, &analysis, descriptor, source)
    });
    let output = generate_virtual_ts_with_generic(
        &analysis.croquis,
        analysis.script_content.as_deref(),
        Some(root),
        analysis.script_offset,
        template_offset,
        &VirtualTsOptions::default(),
        analysis.split_script_setup_offsets(descriptor),
        GenericParameters::from_setup(&descriptor.source, descriptor).as_ref(),
    );
    (
        VirtualDocument::from_emission(
            cstr!("{base_uri}.__template.ts").to_string(),
            output.code.to_string(),
            VirtualLanguage::Template,
            output.mapping,
        ),
        packet,
    )
}

/// A template fragment, with an optional setup script, as the checker document.
///
/// `template_offset` is the fragment's start in the authored file. Script
/// mappings use `script_offset` the same way.
/// `generic` is the setup's anchored plan; a fragment without one has none.
pub(super) fn fragment_document(
    script: Option<&str>,
    script_setup: bool,
    script_offset: u32,
    generic: Option<&GenericParameters>,
    root: &RootNode<'_>,
    template_offset: u32,
    uri: String,
) -> VirtualDocument {
    fragment_document_demand_with_reuse(
        script,
        script_setup,
        script_offset,
        generic,
        root,
        template_offset,
        uri,
        None,
        None,
    )
    .0
}

/// A template fragment whose bounded semantic hints came from one authenticated
/// original Davinci owner. The Relief root remains the output/recovery owner.
#[expect(
    clippy::too_many_arguments,
    reason = "one fragment owner and its anchored plan"
)]
pub(super) fn fragment_document_with_semantic_reuse(
    script: Option<&str>,
    script_setup: bool,
    script_offset: u32,
    generic: Option<&GenericParameters>,
    root: &RootNode<'_>,
    template_offset: u32,
    uri: String,
    reuse: TemplateSemanticReuse,
) -> VirtualDocument {
    fragment_document_demand_with_reuse(
        script,
        script_setup,
        script_offset,
        generic,
        root,
        template_offset,
        uri,
        None,
        Some(reuse),
    )
    .0
}

#[expect(
    clippy::too_many_arguments,
    reason = "one fragment owner and its anchored plan"
)]
pub(super) fn fragment_document_demand(
    script: Option<&str>,
    script_setup: bool,
    script_offset: u32,
    generic: Option<&GenericParameters>,
    root: &RootNode<'_>,
    template_offset: u32,
    uri: String,
    source: Option<&str>,
) -> (
    VirtualDocument,
    Option<super::occurrences::PhysicalOccurrences>,
) {
    fragment_document_demand_with_reuse(
        script,
        script_setup,
        script_offset,
        generic,
        root,
        template_offset,
        uri,
        source,
        None,
    )
}

#[expect(
    clippy::too_many_arguments,
    reason = "one fragment owner and its anchored plan"
)]
fn fragment_document_demand_with_reuse(
    script: Option<&str>,
    script_setup: bool,
    script_offset: u32,
    generic: Option<&GenericParameters>,
    root: &RootNode<'_>,
    template_offset: u32,
    uri: String,
    source: Option<&str>,
    reuse: Option<TemplateSemanticReuse>,
) -> (
    VirtualDocument,
    Option<super::occurrences::PhysicalOccurrences>,
) {
    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    if source.is_some() {
        analyzer = analyzer.with_binding_occurrences();
    }
    if let Some(reuse) = reuse {
        analyzer = analyzer.with_template_semantic_reuse(reuse);
    }
    if let Some(script) = script {
        if script_setup {
            analyzer.analyze_script_setup_with_generic(script, generic.map(GenericParameters::raw));
        } else {
            analyzer.analyze_script(script);
        }
    }
    analyzer.analyze_template(root);
    let (summary, packet) = if source.is_some() {
        analyzer.finish_with_binding_occurrences()
    } else {
        (analyzer.finish(), None)
    };
    let packet = source.zip(packet).and_then(|(source, packet)| {
        super::occurrences::PhysicalOccurrences::from_fragment(
            packet,
            script_offset,
            template_offset,
            source,
        )
    });
    let output = generate_virtual_ts_with_generic(
        &summary,
        script,
        Some(root),
        script_offset,
        template_offset,
        &VirtualTsOptions::default(),
        None,
        generic.filter(|_| script_setup),
    );
    (
        VirtualDocument::from_emission(
            uri,
            output.code.to_string(),
            VirtualLanguage::Template,
            output.mapping,
        ),
        packet,
    )
}
