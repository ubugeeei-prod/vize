use tower_lsp::lsp_types::{Location, Url};
use vize_shared_lib::{FxHashMap, FxHashSet, String};
use vize_typechecker_session::{LspPosition, LspRange};

use super::{CanonicalVirtualDocument, IndexedDocument, location_matches_uri_cached};
use crate::ide::diagnostics::VirtualTsResult;

mod binding_links;
mod binding_roles;

pub(crate) use binding_links::{indexed_linked_semantic_positions, linked_semantic_positions};
mod component_arguments;
mod component_props;

pub(crate) use component_props::{
    component_prop_location_matches, component_prop_navigation_identity_matches,
    matching_component_prop_navigation_positions,
};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct CanonicalSemanticPosition {
    pub(crate) request_uri: String,
    pub(crate) line: u32,
    pub(crate) character: u32,
}

impl CanonicalSemanticPosition {
    pub(crate) fn sort_dedup(positions: &mut Vec<Self>) {
        positions.sort_by(|left, right| {
            (&left.request_uri, left.line, left.character).cmp(&(
                &right.request_uri,
                right.line,
                right.character,
            ))
        });
        positions.dedup();
    }
}

#[derive(Default)]
pub(crate) struct ComponentPropNavigationMatches {
    pub(crate) positions: Vec<CanonicalSemanticPosition>,
    pub(crate) names: FxHashSet<String>,
    pub(crate) authored_definitions: Vec<Location>,
    pub(crate) navigation_identities: ComponentPropNavigationIdentities,
    pub(crate) source_cache: ComponentPropSourceCache,
}

pub(crate) type ComponentPropNavigationIdentities =
    FxHashMap<CanonicalSemanticPosition, Vec<Location>>;
pub(crate) type ComponentPropSourceCache = FxHashMap<Url, Option<std::string::String>>;

/// Return every live TypeScript identity Canon materialized for one authored
/// source position. Importer-scoped package shadows intentionally duplicate a
/// physical source under distinct native module identities; project-wide
/// references and rename query each identity once, then map and deduplicate the
/// results back to authored locations.
pub(crate) fn materialized_semantic_positions(
    state: &crate::server::ServerState,
    document: &CanonicalVirtualDocument,
    source_uri: &tower_lsp::lsp_types::Url,
    source_offset: usize,
) -> Vec<CanonicalSemanticPosition> {
    let mut positions = Vec::new();
    if same_authored_uri(state, &document.source_uri, source_uri)
        && let Some(offset) = super::source_offset_to_virtual_generated_offset(
            &document.virtual_result,
            source_offset,
        )
    {
        let (line, character) =
            crate::ide::offset_to_position(&document.virtual_result.code, offset);
        positions.push(CanonicalSemanticPosition {
            request_uri: document.request_uri.clone(),
            line,
            character,
        });
    }
    positions.extend(document.dependencies.iter().filter_map(|source| {
        if !same_authored_uri(state, &source.source_uri, source_uri) {
            return None;
        }
        let offset = super::source_offset_to_virtual_generated_offset(
            &source.virtual_result,
            source_offset,
        )?;
        let (line, character) = crate::ide::offset_to_position(&source.virtual_result.code, offset);
        Some(CanonicalSemanticPosition {
            request_uri: source.request_uri.clone(),
            line,
            character,
        })
    }));
    positions.extend(
        document
            .materialized_sources
            .iter()
            .filter(|source| same_authored_uri(state, &source.source_uri, source_uri))
            .filter(|source| {
                !location_matches_uri_cached(state, &source.request_uri, &document.request_uri)
                    && !document.dependencies.iter().any(|dependency| {
                        location_matches_uri_cached(
                            state,
                            &source.request_uri,
                            &dependency.request_uri,
                        )
                    })
            })
            .filter_map(|source| {
                let offset = super::mapping::materialized_source_offset_to_generated_offset(
                    source,
                    source_offset,
                )?;
                let (line, character) =
                    crate::ide::offset_to_position(&source.virtual_result.code, offset);
                Some(CanonicalSemanticPosition {
                    request_uri: source.request_uri.clone(),
                    line,
                    character,
                })
            }),
    );
    CanonicalSemanticPosition::sort_dedup(&mut positions);
    positions
}

fn same_authored_uri(
    state: &crate::server::ServerState,
    left: &tower_lsp::lsp_types::Url,
    right: &tower_lsp::lsp_types::Url,
) -> bool {
    if left == right {
        return true;
    }
    match (left.to_file_path(), right.to_file_path()) {
        (Ok(left), Ok(right)) => {
            state.canonical_editor_path(&left) == state.canonical_editor_path(&right)
        }
        _ => false,
    }
}

pub(super) fn virtual_result<'a>(
    state: &crate::server::ServerState,
    document: &'a CanonicalVirtualDocument,
    uri: &str,
) -> Option<(&'a String, &'a VirtualTsResult)> {
    indexed_result(
        document,
        super::uri_index::matching_document(state, document, uri),
    )
}

impl<'a> super::CanonicalUriIndex<'a> {
    pub(crate) fn virtual_result(&self, uri: &str) -> Option<(&'a String, &'a VirtualTsResult)> {
        indexed_result(self.document(), self.get(uri))
    }
}

fn indexed_result<'a>(
    document: &'a CanonicalVirtualDocument,
    matched: Option<IndexedDocument<'a>>,
) -> Option<(&'a String, &'a VirtualTsResult)> {
    Some(match matched? {
        IndexedDocument::Primary => (&document.request_uri, &document.virtual_result),
        IndexedDocument::Dependency(dependency) => {
            (&dependency.request_uri, &dependency.virtual_result)
        }
        IndexedDocument::Materialized(source) => (&source.request_uri, &source.virtual_result),
    })
}

pub(crate) fn tower_range(range: tower_lsp::lsp_types::Range) -> LspRange {
    LspRange {
        start: LspPosition {
            line: range.start.line,
            character: range.start.character,
        },
        end: LspPosition {
            line: range.end.line,
            character: range.end.character,
        },
    }
}

#[cfg(test)]
mod semantic_position_tests {
    use tower_lsp::lsp_types::Url;
    use vize_typechecker::ImportSourceMap;
    use vize_typechecker_session::CorsaMaterializedMappingKind;

    use super::materialized_semantic_positions;
    use crate::ide::corsa_support::canonical::{
        CanonicalMaterializedSource, CanonicalVirtualDocument,
    };
    use crate::ide::diagnostics::VirtualTsResult;

    fn identity_result(code: &str) -> VirtualTsResult {
        VirtualTsResult {
            code: code.into(),
            source_mappings: Vec::new(),
            semantic_links: Vec::new(),
            prop_default_key_links: Vec::new(),
            diagnostic_mappings: Vec::new(),
            import_source_map: ImportSourceMap::empty(),
        }
    }

    #[test]
    fn authored_identity_uses_direct_offsets_without_querying_an_unrelated_host() {
        let state = crate::server::ServerState::new();
        let host_uri = Url::parse("file:///workspace/Host.vue").unwrap();
        let package_uri = Url::parse("file:///workspace/node_modules/pkg/index.ts").unwrap();
        let source = "export const shared = 1\n";
        let offset = source.find("shared").unwrap() + 3;
        let document = CanonicalVirtualDocument {
            source_uri: host_uri,
            request_uri: "file:///mirror/Host.vue.ts".into(),
            virtual_result: identity_result("export {};\n"),
            dependencies: Vec::new(),
            materialized_sources: vec![CanonicalMaterializedSource {
                source_uri: package_uri.clone(),
                source: source.into(),
                request_uri: "file:///mirror/node_modules/pkg/index.ts".into(),
                virtual_result: identity_result(source),
                mapping_kind: CorsaMaterializedMappingKind::AuthoredIdentity,
            }],
            session_project_roots: vec!["/mirror".into()],
            source_catalogs: Vec::new(),
        };

        let positions = materialized_semantic_positions(&state, &document, &package_uri, offset);

        assert_eq!(positions.len(), 1);
        assert_eq!(
            positions[0].request_uri,
            "file:///mirror/node_modules/pkg/index.ts"
        );
        assert_eq!((positions[0].line, positions[0].character), (0, 16));
    }
}
