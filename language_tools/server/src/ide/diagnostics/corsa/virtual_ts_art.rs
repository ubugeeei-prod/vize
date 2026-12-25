//! Virtual TypeScript generation for standalone `.art.vue` files.
//!
//! Every authored `<variant>` gets its own typed document over the same
//! authored script context. One document per file would type-check whichever
//! variant happened to be default and leave every other variant's expressions
//! outside the checker entirely (#4015).

use tower_lsp::lsp_types::{Diagnostic, DiagnosticSeverity, NumberOrString, Range, Url};
use vize_semantic::{Drawer, DrawerOptions};
use vize_shared_lib::cstr;
use vize_typechecker::virtual_ts::{
    GenericParameters, VirtualTsOptions, generate_virtual_ts_with_generic,
};

use super::super::{DiagnosticService, VirtualTsResult, sources};
use super::virtual_ts_art_bindings::add_art_target_component_bindings;

/// One art variant projected into its own typed virtual TypeScript document.
pub(in crate::ide::diagnostics) struct ArtVariantVirtualTs {
    /// Position of the authored `<variant>` inside the `<art>` block.
    pub(in crate::ide::diagnostics) variant_index: usize,
    pub(in crate::ide::diagnostics) virtual_result: VirtualTsResult,
}

pub(in crate::ide::diagnostics) struct ArtVirtualTsResult {
    pub(in crate::ide::diagnostics) variants: Vec<ArtVariantVirtualTs>,
}

/// Virtual document identity for one art variant.
///
/// The first variant keeps the plain `<file>.ts` identity the single-document
/// generation used, so an already-open session is updated rather than joined by
/// a second copy of the same file. Every identity stays in the authored
/// directory, so relative specifiers resolve exactly as before.
pub(in crate::ide::diagnostics) fn art_variant_virtual_name(
    uri: &Url,
    variant_index: usize,
) -> String {
    let path = uri
        .to_file_path()
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_else(|_| uri.path().to_owned());
    if variant_index == 0 {
        cstr!("{path}.ts").to_string()
    } else {
        cstr!("{path}.art_variant_{variant_index}.ts").to_string()
    }
}

/// The authored script context shared by every variant of one art file.
struct ArtScriptContext {
    script: String,
    script_offset: u32,
    /// The `<script setup generic>` plan, anchored at the attribute.
    generic: Option<GenericParameters>,
}

impl DiagnosticService {
    /// `descriptor` is the resident parse of `content`. Offsets in it address
    /// that buffer; a rejected SFC has no virtual document.
    pub(in crate::ide::diagnostics) fn generate_virtual_ts_for_art_with_dependencies(
        content: &str,
        descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
        base_options: &VirtualTsOptions,
    ) -> Option<ArtVirtualTsResult> {
        let art_allocator = vize_shared_lib::Allocator::new();
        let art_desc = vize_gallery::parse_art(
            &art_allocator,
            content,
            vize_gallery::ArtParseOptions::default(),
        )
        .ok()?;

        let target_component = descriptor
            .script_setup
            .as_ref()
            .and_then(|script_setup| {
                crate::virtual_code::find_define_art_target_component(script_setup.content.as_ref())
            })
            .or_else(|| {
                art_desc
                    .metadata
                    .component
                    .and_then(crate::virtual_code::art_target_component_from_source)
            });
        let script = art_script_context(content, descriptor);

        let mut variants = Vec::new();
        for (variant_index, variant) in art_desc.variants.iter().enumerate() {
            let Some(template_offset) = borrowed_offset(content, variant.template) else {
                continue;
            };
            if variant.template.trim().is_empty() {
                continue;
            }

            let generated = Self::generate_art_variant_virtual_ts(
                &script,
                variant.template,
                template_offset,
                target_component.as_ref(),
                base_options,
            );
            variants.push(ArtVariantVirtualTs {
                variant_index,
                virtual_result: generated.virtual_result,
            });
        }

        if variants.is_empty() {
            return None;
        }

        Some(ArtVirtualTsResult { variants })
    }

    fn generate_art_variant_virtual_ts(
        script: &ArtScriptContext,
        template_content: &str,
        template_offset: u32,
        target_component: Option<&crate::virtual_code::ArtTargetComponent>,
        base_options: &VirtualTsOptions,
    ) -> ArtVariantGeneration {
        let script_content = script.script.as_str();
        let template_allocator = vize_shared_lib::Allocator::new();
        let (template_ast, _) = vize_parser::parse(&template_allocator, template_content);

        let mut analyzer = Drawer::with_options(DrawerOptions::full());
        analyzer.analyze_script_setup_with_generic(
            script_content,
            script.generic.as_ref().map(GenericParameters::raw),
        );
        analyzer.analyze_template(&template_ast);

        let summary = analyzer.finish();
        let mut virtual_ts_options = base_options.clone();
        if let Some(target) = target_component {
            add_art_target_component_bindings(&mut virtual_ts_options, &summary, target);
        }

        let output = generate_virtual_ts_with_generic(
            &summary,
            Some(script_content),
            Some(&template_ast),
            script.script_offset,
            template_offset,
            &virtual_ts_options,
            None,
            script.generic.as_ref(),
        );
        let code = output.code;

        ArtVariantGeneration {
            virtual_result: VirtualTsResult::from_projection(
                code,
                output.mapping,
                Default::default(),
            ),
        }
    }
}

/// An invalid Art container is refused explicitly instead of being published
/// as a clean, checked file.
pub(in crate::ide::diagnostics) fn invalid_art_diagnostic(
    content: &str,
    descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
) -> Option<Diagnostic> {
    let allocator = vize_shared_lib::Allocator::new();
    let error = vize_gallery::parse_art(
        &allocator,
        content,
        vize_gallery::ArtParseOptions::default(),
    )
    .err()?;
    let template_tag = descriptor.template.as_ref().and_then(|template| {
        let start = content.get(..template.loc.start)?.rfind("<template")?;
        Some(start..template.loc.start)
    });
    let (range, message) = match (&error, template_tag) {
        (vize_gallery::ArtParseError::NoArtBlock, Some(tag)) => {
            let (start_line, start_character) = crate::ide::offset_to_position(content, tag.start);
            let (end_line, end_character) = crate::ide::offset_to_position(content, tag.end);
            (
                Range::new(
                    tower_lsp::lsp_types::Position::new(start_line, start_character),
                    tower_lsp::lsp_types::Position::new(end_line, end_character),
                ),
                "Art files need an `<art>` block with `<variant>` templates; this `<template>` is not type checked.".to_string(),
            )
        }
        _ => (
            Range::default(),
            cstr!("This Art file is not type checked: {error}.").to_string(),
        ),
    };
    Some(Diagnostic {
        range,
        severity: Some(DiagnosticSeverity::ERROR),
        code: Some(NumberOrString::String("invalid-art".to_string())),
        source: Some(sources::TYPE_CHECKER.to_string()),
        message,
        ..Default::default()
    })
}

struct ArtVariantGeneration {
    virtual_result: VirtualTsResult,
}

/// Project the authored `<script setup>` (or classic `<script>`) into the
/// module-level context every variant document is generated against.
fn art_script_context(
    content: &str,
    descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
) -> ArtScriptContext {
    let (script, script_offset) = if let Some(script_setup) = descriptor.script_setup.as_ref() {
        let isolate = !script_setup
            .attrs
            .get("isolate")
            .is_some_and(|value| value.as_ref().eq_ignore_ascii_case("false"));
        let parts = crate::virtual_code::analyze_art_script_setup(
            script_setup.content.as_ref(),
            script_setup.loc.start,
            isolate,
        );
        let kept = parts
            .shared_imports
            .iter()
            .chain(parts.isolated_body.iter())
            .map(|chunk| {
                (
                    chunk.source_start - script_setup.loc.start,
                    chunk.source_end - script_setup.loc.start,
                )
            })
            .collect::<Vec<_>>();

        (
            blank_dropped_statements(script_setup.content.as_ref(), &kept),
            script_setup.loc.start as u32,
        )
    } else if let Some(classic) = descriptor.script.as_ref() {
        (
            classic.content.as_ref().to_owned(),
            classic.loc.start as u32,
        )
    } else {
        (String::new(), 0)
    };

    ArtScriptContext {
        script,
        script_offset,
        generic: GenericParameters::from_setup(content, descriptor),
    }
}

/// Replace every statement the art decomposition drops (`defineArt(...)`, and
/// the target component's own import under `isolate`) with blanks of the same
/// byte length, keeping line breaks.
///
/// Concatenating only the kept chunks would be shorter and reordered, so the
/// generator's `script_offset + local` arithmetic would place every later
/// script diagnostic and hover on the wrong authored line (#4015).
fn blank_dropped_statements(script: &str, kept: &[(usize, usize)]) -> String {
    let mut projected = String::with_capacity(script.len());
    for (offset, character) in script.char_indices() {
        if kept
            .iter()
            .any(|(start, end)| offset >= *start && offset < *end)
            || character == '\n'
            || character == '\r'
        {
            projected.push(character);
        } else {
            for _ in 0..character.len_utf8() {
                projected.push(' ');
            }
        }
    }
    projected
}

/// Byte offset of a slice borrowed out of `source`, or `None` when the parser
/// handed back a copy instead of a borrow. Pointer arithmetic across unrelated
/// allocations would otherwise fabricate a mapping into the authored file.
fn borrowed_offset(source: &str, slice: &str) -> Option<u32> {
    let base = source.as_ptr() as usize;
    let start = slice.as_ptr() as usize;
    if start < base || start.checked_add(slice.len())? > base + source.len() {
        return None;
    }
    u32::try_from(start - base).ok()
}
