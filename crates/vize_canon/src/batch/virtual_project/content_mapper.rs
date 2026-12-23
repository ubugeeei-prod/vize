//! TypeScript content-mapper projection for Vue single-file components.

use std::ops::Range;
use std::path::Path;

use vize_atelier_core::TemplateSyntaxMode;
use vize_atelier_sfc::{SfcParseOptions, parse_sfc};
use vize_l0::ToCompactString;

use crate::batch::error::CorsaResult;
use crate::virtual_ts::{ProjectionFeatures, ProjectionMeta, VirtualTsOptions, VizeMapping};

mod alias;
use alias::is_synthetic_content_mapper_identifier;

mod protocol;
use protocol::protocol_semantic_links;
pub use protocol::{
    CONTENT_MAPPER_GENERATED_DIAGNOSTIC_CODE, CONTENT_MAPPER_SFC_PARSE_ERROR_CODE,
    CONTENT_MAPPER_VIRTUAL_EXTENSION, ContentMapperDiagnostic, ContentMapperDiagnosticDirective,
    ContentMapperDiagnosticDirectives, ContentMapperSemanticLink, ContentMapperSpan,
    ContentMapperTransform, ContentMapperUnusedExpectDiagnostic,
};

mod diagnostics;
use diagnostics::sfc_parse_diagnostic;

mod directive_table;
mod directives;
mod unmapped_ignores;
use directive_table::content_mapper_diagnostic_directives;
use directives::with_owned_input_echoes;

mod component_name;
use component_name::content_mapper_component_name;

use super::art_usage::apply_musea_art_globals;
use super::build::{descriptor_uses_jsx_script, prepend_vue_jsx_reference};
use super::diagnostics::invalid_sfc_fallback_virtual_ts;
use super::javascript_sfc::{descriptor_is_unchecked_javascript, prepare_script_blocks};
use super::vue_codegen::{GeneratedVueFile, VueCodegenOptions, generate_vue_virtual_ts};

mod component_export;
mod masked_spans;
mod quoted_spans;
mod span_features;
mod span_normalize;
mod unfinished_script;

use span_features::content_mapper_span_features;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(usize)]
enum ContentMapperSpanKind {
    Verbatim = 0,
    Atom = 1,
    Alias = 2,
}

mod options;
mod publish;
pub use options::ContentMapperTransformOptions;

mod project_context;
pub use project_context::ContentMapperTypeSources;
pub use project_context::{
    generate_vue_content_mapper_transform, generate_vue_content_mapper_transform_with_options,
    generate_vue_content_mapper_transform_with_project_context,
    generate_vue_content_mapper_transform_with_project_options,
    generate_vue_content_mapper_transform_with_type_sources,
};

fn transform_with_router_context(
    path: &Path,
    content: &str,
    transform_options: ContentMapperTransformOptions,
    typed_router: Option<super::typed_router::Config<'_>>,
    type_sources: Option<&super::setup_props::RuntimePropResolveCache>,
) -> CorsaResult<ContentMapperTransform> {
    // Every public entry point lands here, so each gets the complete table.
    vize_l0::profile!(
        "canon.content_mapper.transform",
        transform_with_shared_sources(
            path,
            content,
            transform_options,
            typed_router,
            Some(Default::default()),
            type_sources,
        )
        .map(ContentMapperTransform::with_unmapped_ignores)
    )
}

/// The explicit directive table, before unmapped ignores, so tests can
/// compare ownership echoes and expectations alone.
#[cfg(test)]
fn transform_with_diagnostic_ownership(
    path: &Path,
    content: &str,
    transform_options: ContentMapperTransformOptions,
    typed_router: Option<super::typed_router::Config<'_>>,
    diagnostic_ownership: Option<
        crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector,
    >,
) -> CorsaResult<ContentMapperTransform> {
    transform_with_shared_sources(
        path,
        content,
        transform_options,
        typed_router,
        diagnostic_ownership,
        None,
    )
}

fn transform_with_shared_sources(
    path: &Path,
    content: &str,
    transform_options: ContentMapperTransformOptions,
    typed_router: Option<super::typed_router::Config<'_>>,
    diagnostic_ownership: Option<
        crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector,
    >,
    type_sources: Option<&super::setup_props::RuntimePropResolveCache>,
) -> CorsaResult<ContentMapperTransform> {
    let authored_content = content;
    let authored = crate::authored_sfc::AuthoredSfc::new(content);
    let content = authored.analyzed();
    let descriptor = match parse_sfc(
        content,
        SfcParseOptions {
            filename: path.to_string_lossy().to_compact_string(),
            ..Default::default()
        },
    ) {
        Ok(descriptor) => descriptor,
        Err(error) => {
            return Ok(ContentMapperTransform {
                text: invalid_sfc_fallback_virtual_ts(),
                extension: CONTENT_MAPPER_VIRTUAL_EXTENSION,
                mappings: Vec::new(),
                semantic_links: Vec::new(),
                diagnostic_directives: None,
                diagnostics: vec![sfc_parse_diagnostic(content, &error)],
            });
        }
    };

    let descriptor = prepare_script_blocks(descriptor);
    let loose_unknown_props =
        !super::vue_compiler_comments::apply(content, transform_options.virtual_ts_check_options())
            .check_unknown_props;
    let suppress_typescript_diagnostics =
        !transform_options.check_javascript && descriptor_is_unchecked_javascript(&descriptor);
    let use_tsx = descriptor_uses_jsx_script(&descriptor);
    let component_name = content_mapper_component_name(path);
    let mut virtual_ts_options = VirtualTsOptions::default();
    apply_musea_art_globals(path, &mut virtual_ts_options);
    let GeneratedVueFile {
        mut code,
        mut mappings,
        mapping_meta,
        mut generic_copies,
        mut semantic_links,
        mut prop_default_key_links,
        diagnostics,
        script_syntax_error,
        javascript,
        ..
    } = generate_vue_virtual_ts(
        path,
        content,
        &descriptor,
        &virtual_ts_options,
        VueCodegenOptions {
            diagnostic_ownership: diagnostic_ownership.as_ref(),
            check_options: transform_options.virtual_ts_check_options(),
            typed_router,
            preserve_unused_diagnostics: transform_options.preserve_unused_diagnostics,
            check_javascript: transform_options.check_javascript,
            configured_global_template_ref: transform_options.configured_global_template_ref,
            options_api: transform_options.options_api(),
            preserve_authored_component: true,
            preserve_script_on_template_error: true,
            component_name: Some(component_name.as_str()),
            template_use_navigation: !transform_options.diagnostics_only(),
            external_component_attrs_module: transform_options
                .external_component_attrs_module
                .then_some(if transform_options.external_component_type_helpers {
                    crate::virtual_ts::ComponentHelperModule::Types
                } else {
                    crate::virtual_ts::ComponentHelperModule::Attributes
                }),
            preserve_event_navigation: !transform_options.diagnostics_only(),
            omit_navigation_references: transform_options.diagnostics_only(),
            legacy_vue2: false,
            // The dialect `vize check` derives from `vueCompilerOptions.target`.
            dialect: transform_options
                .checks
                .vue_compiler_target
                .unwrap_or_default(),
            template_syntax: TemplateSyntaxMode::default(),
            experimental_in_tag_comments: false,
            experimental_patterned_template: false,
            experimental_strict_slot_children: false,
            hoist_shared_preamble: transform_options.shared_virtual_module(),
            local_component_ownership_helpers: false,
            inline_auto_import_stubs: true,
            omit_vite_client_reference: true,
            tsx_module: true,
            javascript_module: transform_options.allow_javascript,
            declaration_key: transform_options.declaration_key,
            runtime_prop_resolve_cache: type_sources,
        },
    )?;
    let diagnostics = diagnostics::publish(&authored, authored_content, diagnostics);
    if script_syntax_error
        && transform_options.diagnostics_only()
        && let Some(script) = unfinished_script::project(
            &authored,
            authored_content,
            &descriptor,
            suppress_typescript_diagnostics,
        )
    {
        return Ok(script.into_transform(diagnostics));
    }
    publish::publish_content_mapper_text(
        &mut code,
        diagnostic_ownership.as_ref(),
        transform_options.shared_virtual_module(),
        javascript,
    );

    let unprefixed_len = code.len();
    if use_tsx {
        let previous_length = code.len();
        prepend_vue_jsx_reference(
            &mut code,
            &mut mappings,
            &mut semantic_links,
            &mut prop_default_key_links,
        );
        if let Some(collector) = &diagnostic_ownership {
            collector
                .borrow_mut()
                .note_generated_insertion(0, code.len() - previous_length);
        }
    }
    let writes_declarations =
        transform_options.declaration_key.is_some() && transform_options.shared_virtual_module();
    for line in [
        writes_declarations.then_some(publish::HELPER_REFERENCE),
        suppress_typescript_diagnostics.then_some(publish::TYPESCRIPT_NOCHECK_DIRECTIVE),
    ]
    .into_iter()
    .flatten()
    {
        let previous_length = code.len();
        publish::prepend_line(
            line,
            &mut code,
            &mut mappings,
            &mut semantic_links,
            &mut prop_default_key_links,
        );
        if let Some(collector) = &diagnostic_ownership {
            collector
                .borrow_mut()
                .note_generated_insertion(0, code.len() - previous_length);
        }
    }
    if let Some(copies) = &mut generic_copies {
        copies.shift_generated(code.len() - unprefixed_len);
    }

    // Echo ownership is read on the analyzed text (see `directive_table`).
    let analyzed_mappings = authored.is_derived().then(|| mappings.clone());
    authored.remap_mappings(&mut mappings);
    let content = authored_content;
    let spans = protocol_spans(content, &code, &mappings, &mapping_meta);
    let (mut diagnostic_echoes, callback_primaries, diagnostic_primaries) = diagnostic_ownership
        .map(|collector| {
            let mut ownership = collector.into_inner();
            let callback_primaries = ownership.take_callback_primaries();
            let primaries = ownership.diagnostic_primaries();
            (ownership.into_echoes(), callback_primaries, primaries)
        })
        .unwrap_or_default();
    for echo in &mut diagnostic_echoes {
        echo.authored = authored.to_authored(echo.authored.clone());
    }
    let directives = content_mapper_diagnostic_directives(
        &authored,
        &descriptor,
        &code,
        &spans,
        &diagnostic_echoes,
        &diagnostic_primaries,
        generic_copies.as_ref(),
        analyzed_mappings.as_deref().unwrap_or(&mappings),
        &mapping_meta,
        &callback_primaries,
        loose_unknown_props,
    );
    Ok(ContentMapperTransform {
        extension: match (javascript, use_tsx) {
            (true, true) => ".jsx",
            (true, false) => ".js",
            (false, _) => CONTENT_MAPPER_VIRTUAL_EXTENSION,
        },
        diagnostic_directives: with_owned_input_echoes(directives, &diagnostic_echoes),
        mappings: spans,
        semantic_links: protocol_semantic_links(&semantic_links),
        diagnostics,
        text: code,
    })
}

#[derive(Clone, Debug)]
struct SpanCandidate {
    generated: Range<usize>,
    original: Range<usize>,
    kind: ContentMapperSpanKind,
}

fn protocol_spans(
    source: &str,
    generated: &str,
    mappings: &[VizeMapping],
    metadata: &[ProjectionMeta],
) -> Vec<ContentMapperSpan> {
    // Protocol diagnostics have no feature bit. Preserve all diagnostic
    // geometry while withholding editor operations from inference-only rows.
    let mut diagnostic_ranges = mappings
        .iter()
        .zip(metadata)
        .filter_map(|(row, meta)| {
            (meta.features == ProjectionFeatures::DIAGNOSTICS).then_some(row.gen_range.clone())
        })
        .collect::<Vec<_>>();
    diagnostic_ranges.sort_by_key(|range| range.start);
    let mut diagnostic_regions: Vec<Range<usize>> = Vec::new();
    for range in diagnostic_ranges {
        if let Some(previous) = diagnostic_regions.last_mut()
            && range.start <= previous.end
        {
            previous.end = previous.end.max(range.end);
        } else {
            diagnostic_regions.push(range);
        }
    }
    let mut candidates = quoted_spans::candidates(source, generated, mappings);

    masked_spans::expand(&mut candidates, source, generated);
    let mut accepted = span_normalize::normalize(candidates);
    accepted.sort_by_key(|candidate| candidate.generated.start);
    let mut spans = Vec::with_capacity(accepted.len());
    for (index, candidate) in accepted.iter().enumerate() {
        let after =
            diagnostic_regions.partition_point(|range| range.start <= candidate.generated.start);
        let diagnostic_only = after
            .checked_sub(1)
            .and_then(|index| diagnostic_regions.get(index))
            .is_some_and(|range| candidate.generated.end <= range.end);
        let features = if diagnostic_only {
            0
        } else {
            content_mapper_span_features(generated, candidate.generated.start, candidate.kind)
        };
        let previous_end = index
            .checked_sub(1)
            .and_then(|previous| accepted.get(previous))
            .map_or(0, |previous| previous.generated.end);
        let next_start = accepted
            .get(index + 1)
            .map_or(generated.len(), |next| next.generated.start);
        let delimiters = synthetic_delimiters(generated, &candidate.generated)
            .filter(|(open, close)| previous_end <= *open && *close < next_start);
        let target = &candidate.original;
        let delimiter = |at: usize| {
            ContentMapperSpan([
                at,
                1,
                target.start,
                target.len(),
                ContentMapperSpanKind::Atom as usize,
                0,
            ])
        };
        spans.extend(delimiters.map(|(open, _)| delimiter(open)));
        spans.push(ContentMapperSpan([
            candidate.generated.start,
            candidate.generated.len(),
            candidate.original.start,
            candidate.original.len(),
            candidate.kind as usize,
            features,
        ]));
        spans.extend(delimiters.map(|(_, close)| delimiter(close)));
    }
    component_export::insert_spans(&mut spans, mappings, metadata);
    span_features::retain_template_hover_owner(generated, &mut spans);
    span_features::retain_component_prop_hover_owner(generated, &mut spans);
    span_normalize::join_verbatim_runs(source, generated, spans)
}

/// Generated quotes or parentheses around a mapped span that no authored span owns.
///
/// TypeScript reports a quoted key from its opening quote, and a listener
/// check from the `(` of `= ((value) => ...)`. A start in that gap maps to the
/// preceding span's end — the attribute `=` — instead of the authored value.
/// Diagnostic-only atoms on both wrappers keep the anchor on that value
/// (#9753, #11675).
fn synthetic_delimiters(generated: &str, range: &Range<usize>) -> Option<(usize, usize)> {
    let bytes = generated.as_bytes();
    let open = range.start.checked_sub(1)?;
    let open_byte = *bytes.get(open)?;
    let close_byte = *bytes.get(range.end)?;
    let wrapped = (matches!(open_byte, b'"' | b'\'') && close_byte == open_byte)
        || (open_byte == b'(' && close_byte == b')');
    wrapped.then_some((open, range.end))
}

fn candidate(
    source: &str,
    generated: &str,
    generated_range: Range<usize>,
    original_range: Range<usize>,
) -> Option<SpanCandidate> {
    if generated_range.is_empty() || original_range.is_empty() {
        return None;
    }
    let generated_text = generated.get(generated_range.clone())?;
    let original_text = source.get(original_range.clone())?;
    if !is_synthetic_content_mapper_identifier(generated_text)
        && let Some(relative_start) = alias::verbatim_offset(generated_text, original_text)
    {
        let start = generated_range.start + relative_start;
        return Some(SpanCandidate {
            generated: start..start + original_text.len(),
            original: original_range,
            kind: ContentMapperSpanKind::Verbatim,
        });
    }

    Some(SpanCandidate {
        generated: generated_range.clone(),
        original: original_range,
        kind: alias::span_kind(generated, generated_range, original_text),
    })
}
#[expect(clippy::string_slice, reason = "tests assert by panicking")]
#[expect(clippy::disallowed_types, reason = "fixtures use std strings")]
#[cfg(test)]
mod tests;

#[cfg(test)]
#[expect(clippy::expect_used, reason = "fixture assertions fail by panicking")]
mod unused_props_tests;

#[cfg(test)]
mod slot_outlet_diagnostic_tests;

#[cfg(test)]
mod unknown_options_tests;

#[cfg(test)]
mod directive_tests;

#[cfg(test)]
mod typed_router_profile_tests;

#[expect(clippy::string_slice, reason = "tests assert by panicking")]
#[cfg(test)]
mod unfinished_script_tests;

#[cfg(test)]
mod slot_name_diagnostic_tests;
