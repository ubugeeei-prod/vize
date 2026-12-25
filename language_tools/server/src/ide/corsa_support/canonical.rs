use tower_lsp::lsp_types::{Location, Range, Url};
use vize_shared_lib::{String, cstr};
use vize_typechecker_session::LspLocation;

use crate::ide::IdeContext;
use crate::ide::diagnostics::VirtualTsResult;

mod attribute_query;
mod catalog;
mod component_completion;
mod component_project;
mod declaration_range;
mod exact_edits;
mod literal_projections;
mod local_binding_references;
mod mapping;
mod model_links;
mod open;
mod project;
pub(super) mod rename;
mod script;
mod semantic_links;
mod uri_index;
pub(crate) use attribute_query::{
    component_attribute_position, instantiated_component_attribute_position,
    is_component_attribute_query,
};
pub(crate) use script::open_canonical_script_document;
pub(crate) use uri_index::CanonicalUriIndex;
use uri_index::IndexedDocument;

pub(crate) use component_completion::canonical_component_prop_position;
pub(crate) use component_project::open_canonical_virtual_navigation_project_document_strict;
pub(crate) use declaration_range::map_canonical_declaration_location;
pub(crate) use exact_edits::map_canonical_exact_edit_range;
pub(crate) use literal_projections::{
    LiteralProjection, canonical_literal_projections, canonical_projection_at,
};
pub(crate) use local_binding_references::local_binding_reference_position;
use mapping::source_offset_to_virtual_generated_offset;
pub(crate) use mapping::{
    canonical_source_offset_to_position, canonical_symbol_position, in_static_attribute_value,
    map_canonical_lsp_range,
};
pub(super) use mapping::{map_lsp_range_to_source, map_virtual_result_lsp_range_to_source};
pub(crate) use model_links::{model_declaration_ranges, model_linked_semantic_positions};
pub(crate) use open::{
    open_canonical_hover_document_strict, open_canonical_virtual_document,
    open_canonical_virtual_document_strict,
};
pub(crate) use project::{
    CanonicalProjectOpenError, open_canonical_virtual_project_document,
    open_canonical_virtual_workspace_document,
};
pub(crate) use rename::{
    map_canonical_corsa_workspace_edit, map_canonical_prepare_rename,
    merge_canonical_workspace_edits,
};
pub(crate) use semantic_links::materialized_semantic_positions;
pub(crate) use semantic_links::{
    CanonicalSemanticPosition, ComponentPropNavigationIdentities, ComponentPropSourceCache,
    component_prop_location_matches, component_prop_navigation_identity_matches,
    indexed_linked_semantic_positions, linked_semantic_positions,
    matching_component_prop_navigation_positions, tower_range,
};

pub(crate) struct CanonicalVirtualDocument {
    pub(crate) source_uri: Url,
    pub(crate) request_uri: String,
    pub(crate) virtual_result: VirtualTsResult,
    pub(crate) dependencies: Vec<CanonicalDependencyDocument>,
    pub(crate) materialized_sources: Vec<CanonicalMaterializedSource>,
    pub(crate) session_project_roots: Vec<std::path::PathBuf>,
    pub(crate) source_catalogs: Vec<vize_typechecker_session::CorsaSourceCatalog>,
}

pub(crate) struct CanonicalDependencyDocument {
    pub(crate) source_uri: Url,
    pub(crate) source: String,
    pub(crate) request_uri: String,
    pub(crate) virtual_result: VirtualTsResult,
}

pub(crate) struct CanonicalMaterializedSource {
    pub(crate) source_uri: Url,
    pub(crate) source: String,
    pub(crate) request_uri: String,
    pub(crate) virtual_result: VirtualTsResult,
    pub(crate) mapping_kind: vize_typechecker_session::CorsaMaterializedMappingKind,
}

impl CanonicalVirtualDocument {
    /// Authored text retained while the canonical workspace surface is open.
    /// Closed SFCs are dependencies or materialized sources rather than editor
    /// documents, so consumers such as style-reference expansion must resolve
    /// them here instead of consulting only the open-buffer store.
    pub(crate) fn authored_source(&self, uri: &Url) -> Option<&str> {
        self.dependencies
            .iter()
            .find(|dependency| dependency.source_uri == *uri)
            .map(|dependency| dependency.source.as_str())
            .or_else(|| {
                self.materialized_sources
                    .iter()
                    .find(|source| source.source_uri == *uri)
                    .map(|source| source.source.as_str())
            })
    }
}

pub(crate) fn canonical_request_path(uri: &Url) -> String {
    cstr!("{}.ts", uri.path())
}

fn is_canonical_vue_virtual_uri(uri: &Url) -> bool {
    [".vue.ts", ".vue.tsx", ".vue.js", ".vue.jsx"]
        .iter()
        .any(|suffix| uri.path().ends_with(suffix))
}

pub(crate) fn map_canonical_corsa_locations(
    ctx: &IdeContext<'_>,
    doc: &CanonicalVirtualDocument,
    locations: Vec<LspLocation>,
) -> Vec<Location> {
    let index = CanonicalUriIndex::new(ctx.state, doc);
    locations
        .iter()
        .filter_map(|location| map_location(ctx, doc, location, index.get(&location.uri)))
        .collect()
}

pub(crate) fn map_canonical_corsa_location(
    ctx: &IdeContext<'_>,
    doc: &CanonicalVirtualDocument,
    location: &LspLocation,
) -> Option<Location> {
    map_location(
        ctx,
        doc,
        location,
        uri_index::matching_document(ctx.state, doc, &location.uri),
    )
}

fn map_location(
    ctx: &IdeContext<'_>,
    doc: &CanonicalVirtualDocument,
    location: &LspLocation,
    matched: Option<IndexedDocument<'_>>,
) -> Option<Location> {
    if matches!(matched, Some(IndexedDocument::Primary))
        || super::virtual_document_path(&location.uri).as_deref()
            == Some(canonical_request_path(ctx.uri).as_str())
    {
        let range = map_canonical_lsp_range(ctx, doc, &location.range)?;
        return Some(Location {
            uri: ctx.uri.clone(),
            range,
        });
    }

    if let Some(IndexedDocument::Dependency(dependency)) = matched {
        let range = map_virtual_result_lsp_range_to_source(
            &dependency.source,
            &dependency.virtual_result,
            &location.range,
        )?;
        return Some(Location {
            uri: dependency.source_uri.clone(),
            range,
        });
    }

    if let Some(IndexedDocument::Materialized(materialized)) = matched {
        if !materialized.mapping_kind.is_mappable() {
            return None;
        }
        let range = map_virtual_result_lsp_range_to_source(
            &materialized.source,
            &materialized.virtual_result,
            &location.range,
        )?;
        return Some(Location {
            uri: materialized.source_uri.clone(),
            range,
        });
    }

    if let Some(location) = catalog::map_location(ctx, doc, location) {
        return Some(location);
    }

    if let Some(location) = super::external_mirror::map_location(ctx, location) {
        return Some(location);
    }

    if is_private_materialized_uri(ctx.state, doc, &location.uri) {
        return None;
    }

    let uri = super::accessible_external_uri(ctx, &location.uri)?;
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

/// Map an exact Canon-owned materialized module identity to its authored file
/// without interpreting coordinates from a synthetic forwarder. This is only
/// valid for module-specifier definitions, where the destination is the module
/// itself rather than a symbol range inside the generated file.
///
/// Every materialized identity, including a synthetic declaration shadow such
/// as the `.d.vue.ts` forwarder TypeScript selects for a conditional package
/// entry, still stands for exactly one authored file. Because this mapping
/// keeps only that file identity and pins the range to the file origin, it
/// stays correct for synthetic sources whose interiors are not position
/// mappable.
pub(crate) fn map_canonical_materialized_module_location(
    ctx: &IdeContext<'_>,
    doc: &CanonicalVirtualDocument,
    location: &LspLocation,
) -> Option<Location> {
    let materialized = doc.materialized_sources.iter().find(|source| {
        location_matches_uri_cached(ctx.state, &location.uri, &source.request_uri)
    })?;
    let origin = tower_lsp::lsp_types::Position::new(0, 0);
    Some(Location {
        uri: materialized.source_uri.clone(),
        range: Range::new(origin, origin),
    })
}

pub(super) fn location_matches_uri_cached(
    state: &crate::server::ServerState,
    actual: &str,
    expected: &str,
) -> bool {
    actual == expected
        || super::virtual_document_path(actual).as_deref()
            == super::virtual_document_path(expected).as_deref()
        || file_uri_paths_match_cached(state, actual, expected)
}

fn file_uri_paths_match_cached(
    state: &crate::server::ServerState,
    left: &str,
    right: &str,
) -> bool {
    let Some(left) = Url::parse(left)
        .ok()
        .and_then(|uri| uri.to_file_path().ok())
    else {
        return false;
    };
    let Some(right) = Url::parse(right)
        .ok()
        .and_then(|uri| uri.to_file_path().ok())
    else {
        return false;
    };
    state.canonical_editor_path(&left) == state.canonical_editor_path(&right)
}

pub(super) fn is_private_materialized_uri(
    state: &crate::server::ServerState,
    doc: &CanonicalVirtualDocument,
    raw_uri: &str,
) -> bool {
    let Some(path) = Url::parse(raw_uri)
        .ok()
        .and_then(|uri| uri.to_file_path().ok())
    else {
        return false;
    };
    doc.session_project_roots.iter().any(|root| {
        path.starts_with(root)
            || state
                .canonical_editor_path(&path)
                .starts_with(state.canonical_editor_path(root))
    })
}
