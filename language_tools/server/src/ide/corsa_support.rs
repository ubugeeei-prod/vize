//! Shared Corsa helpers for mapping virtual document responses back to Vue SFCs.
#![cfg(feature = "native")]
#![expect(
    clippy::disallowed_types,
    clippy::disallowed_methods,
    reason = "tower-lsp lsp_types take std String/HashMap values, built with to_string/format!"
)]

use tower_lsp::lsp_types::{Location, PrepareRenameResponse, Range, Url};
mod art_script;
pub(crate) use art_script::open_art_script_query;
mod art_template;
pub(crate) use art_template::open_art_template_query;
#[cfg(test)]
mod art_variant_fallback_tests;
mod authored_uri;
pub(crate) use authored_uri::{AuthoredUriResolver, authored_file_uri};
mod canonical;
pub(crate) use canonical::{model_declaration_ranges, model_linked_semantic_positions};
#[cfg(test)]
mod canonical_dependency_tests;
#[cfg(test)]
mod canonical_rename_tests;
#[cfg(test)]
mod canonical_rename_version_tests;
#[cfg(test)]
mod canonical_tests;
mod external_mirror;
mod style_bind;
pub(crate) use style_bind::{StyleBindProjection, StyleBindQuery, style_bind_locations};
mod html_attribute;
#[cfg(test)]
mod html_attribute_tests;
mod html_tag;
mod location_merge;
mod rename_merge;
mod rename_missing;
mod rename_scope;
mod svg_attribute;
mod virtual_document;
mod workspace_edit;

#[cfg(test)]
pub(crate) use canonical::{CanonicalMaterializedSource, canonical_request_path};
pub(crate) use canonical::{
    CanonicalProjectOpenError, CanonicalSemanticPosition, CanonicalUriIndex,
    CanonicalVirtualDocument, ComponentPropNavigationIdentities, ComponentPropSourceCache,
    LiteralProjection, canonical_component_prop_position, canonical_literal_projections,
    canonical_projection_at, canonical_source_offset_to_position, canonical_symbol_position,
    component_attribute_position, component_prop_location_matches,
    component_prop_navigation_identity_matches, in_static_attribute_value,
    indexed_linked_semantic_positions, instantiated_component_attribute_position,
    is_component_attribute_query, linked_semantic_positions, local_binding_reference_position,
    map_canonical_corsa_location, map_canonical_corsa_locations,
    map_canonical_corsa_workspace_edit, map_canonical_declaration_location,
    map_canonical_exact_edit_range, map_canonical_lsp_range,
    map_canonical_materialized_module_location, map_canonical_prepare_rename,
    matching_component_prop_navigation_positions, materialized_semantic_positions,
    merge_canonical_workspace_edits, open_canonical_hover_document_strict,
    open_canonical_script_document, open_canonical_virtual_document,
    open_canonical_virtual_document_strict,
    open_canonical_virtual_navigation_project_document_strict,
    open_canonical_virtual_project_document, open_canonical_virtual_workspace_document,
    tower_range,
};
pub(crate) use html_attribute::{
    html_attribute_request_path, html_attribute_virtual_document, native_dom_attribute_info,
};
pub(crate) use html_tag::{html_tag_request_path, html_tag_virtual_document, native_dom_tag_info};
pub(crate) use location_merge::merge_canonical_locations;
pub(crate) use rename_merge::{merge_authored_rename, sort_text_edits};
pub(crate) use rename_missing::merge_missing_authored_rename;
pub(crate) use rename_scope::RenameScope;
use virtual_document::{
    MatchedVirtualDocument, is_virtual_document_uri, match_virtual_document, virtual_document_path,
};
pub(crate) use workspace_edit::map_corsa_workspace_edit;

use vize_shared_lib::{String, cstr};
use vize_typechecker_session::LspLocation;

use super::IdeContext;
use crate::virtual_code::{ProjectionFeatures, VirtualDocument};

pub(crate) fn template_request_path(uri: &Url) -> String {
    cstr!("{}.template.ts", uri.path())
}

pub(crate) fn art_template_request_path(uri: &Url, variant_index: usize) -> String {
    cstr!("{}.art_variant_{variant_index}.template.ts", uri.path())
}

pub(crate) fn script_request_path(uri: &Url, is_setup: bool) -> String {
    if is_setup {
        cstr!("{}.setup.ts", uri.path())
    } else {
        cstr!("{}.script.ts", uri.path())
    }
}

/// Map a completion cursor, including the valid position immediately after a
/// source expression such as `props.`. Other language features keep half-open
/// source ranges so a cursor between tokens cannot attach to the previous one.
pub(crate) fn completion_source_offset_to_generated(
    document: &VirtualDocument,
    source_offset: u32,
) -> Option<usize> {
    let source_offset = source_offset as usize;
    document
        .source_map
        .to_generated_for(source_offset, ProjectionFeatures::COMPLETION)
        .or_else(|| {
            document
                .source_map
                .rows()
                .filter(|row| {
                    row.meta.features.contains(ProjectionFeatures::COMPLETION)
                        && row.span.src_range.end == source_offset
                })
                .min_by_key(|row| row.span.src_range.len())
                .map(|row| row.span.gen_range.end)
        })
}

pub(crate) fn request_file_uri(path: &str) -> String {
    if path.starts_with("file://") {
        String::from(path)
    } else {
        cstr!("file://{path}")
    }
}

/// Map a batch of Corsa locations back onto the current Vue document.
pub(crate) fn map_corsa_locations(
    ctx: &IdeContext<'_>,
    locations: Vec<LspLocation>,
) -> Vec<Location> {
    locations
        .iter()
        .filter_map(|location| map_corsa_location(ctx, location))
        .collect()
}

/// Map a single Corsa location back to either the Vue SFC or a real file URI.
pub(crate) fn map_corsa_location(ctx: &IdeContext<'_>, location: &LspLocation) -> Option<Location> {
    if let Some(target) = match_virtual_document(ctx, &location.uri) {
        let range = map_virtual_range_for_content(
            target.content(),
            target.document()?,
            &Range {
                start: tower_lsp::lsp_types::Position {
                    line: location.range.start.line,
                    character: location.range.start.character,
                },
                end: tower_lsp::lsp_types::Position {
                    line: location.range.end.line,
                    character: location.range.end.character,
                },
            },
        )?;

        return Some(Location {
            uri: target.uri().clone(),
            range,
        });
    }
    if is_virtual_document_uri(&location.uri) {
        return None;
    }

    if let Some(location) = external_mirror::map_location(ctx, location) {
        return Some(location);
    }

    let uri = accessible_external_uri(ctx, &location.uri)?;
    Some(Location {
        uri,
        range: Range {
            start: tower_lsp::lsp_types::Position {
                line: location.range.start.line,
                character: location.range.start.character,
            },
            end: tower_lsp::lsp_types::Position {
                line: location.range.end.line,
                character: location.range.end.character,
            },
        },
    })
}

/// Reject stale file locations returned from an older checker snapshot.
///
/// Open editor buffers are valid even before their first save. Closed file
/// targets, however, must still exist on disk before they are exposed to the
/// client; otherwise delete/rename races leave a convincing but dead jump.
fn accessible_external_uri(ctx: &IdeContext<'_>, raw_uri: &str) -> Option<Url> {
    let uri = Url::parse(raw_uri).ok()?;
    if uri.scheme() != "file" || ctx.state.documents.contains(&uri) {
        return Some(uri);
    }

    // A private session mirror also exists on disk, but only for the checker.
    let path = uri.to_file_path().ok()?;
    (path.is_file() && !vize_typechecker_session::is_editor_mirror_path(&path)).then_some(uri)
}

/// Translate a Corsa prepare-rename payload into SFC coordinates.
pub(crate) fn map_corsa_prepare_rename(
    ctx: &IdeContext<'_>,
    request_uri: &str,
    response: PrepareRenameResponse,
) -> Option<PrepareRenameResponse> {
    let target = match_virtual_document(ctx, request_uri)?;

    match response {
        PrepareRenameResponse::Range(range) => {
            map_virtual_range_for_content(target.content(), target.document()?, &range)
                .map(PrepareRenameResponse::Range)
        }
        // The placeholder Corsa reports is sliced out of the *generated*
        // document, so it describes neither the authored span nor even a valid
        // identifier once the range is mapped back. Answer with the authored
        // range alone and let the client seed the rename from the SFC text.
        PrepareRenameResponse::RangeWithPlaceholder { range, .. } => {
            map_virtual_range_for_content(target.content(), target.document()?, &range)
                .map(PrepareRenameResponse::Range)
        }
        PrepareRenameResponse::DefaultBehavior { default_behavior } => {
            Some(PrepareRenameResponse::DefaultBehavior { default_behavior })
        }
    }
}

pub(crate) fn map_virtual_range(
    ctx: &IdeContext<'_>,
    document: &VirtualDocument,
    range: &Range,
) -> Option<Range> {
    map_virtual_range_for_content(&ctx.content, document, range)
}

fn map_virtual_range_for_content(
    content: &str,
    document: &VirtualDocument,
    range: &Range,
) -> Option<Range> {
    let generated_start =
        super::position_to_offset(&document.content, range.start.line, range.start.character)?;
    let generated_end =
        super::position_to_offset(&document.content, range.end.line, range.end.character)?;

    let source_range = if generated_end > generated_start {
        document
            .source_map
            .generated_range_to_authored(generated_start..generated_end)?
    } else {
        let source_offset = document.source_map.to_authored(generated_start)?;
        source_offset..source_offset
    };

    let (start_line, start_character) = super::offset_to_position(content, source_range.start);
    let (end_line, end_character) = super::offset_to_position(content, source_range.end);

    Some(Range {
        start: tower_lsp::lsp_types::Position {
            line: start_line,
            character: start_character,
        },
        end: tower_lsp::lsp_types::Position {
            line: end_line,
            character: end_character,
        },
    })
}
