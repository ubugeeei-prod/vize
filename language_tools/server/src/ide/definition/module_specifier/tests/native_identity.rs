//! Mapping-contract controls; these do not simulate a stock-provider response.

use serde_json::{Value, json};
use tempfile::{TempDir, tempdir};
use tower_lsp::lsp_types::Url;
use vize_typechecker_session::{LspLocation, LspPosition, LspRange};

use super::super::{ModuleLocationMapping, module_definition_from_native};
use crate::ide::corsa_support::{CanonicalMaterializedSource, CanonicalVirtualDocument};
use crate::ide::diagnostics::VirtualTsResult;
use crate::{ide::IdeContext, server::ServerState};

struct Fixture {
    directory: TempDir,
    state: ServerState,
    importer: Url,
    selected: Url,
    document: CanonicalVirtualDocument,
}

fn empty_projection() -> VirtualTsResult {
    VirtualTsResult {
        code: "".into(),
        source_mappings: Vec::new(),
        semantic_links: Vec::new(),
        prop_default_key_links: Vec::new(),
        diagnostic_mappings: Vec::new(),
        import_source_map: vize_typechecker::ImportSourceMap::empty(),
    }
}

impl Fixture {
    fn new() -> Self {
        let directory = tempdir().expect("workspace");
        let importer = Url::from_file_path(directory.path().join("Importer.vue")).unwrap();
        let selected_path = directory.path().join("Selected.vue");
        std::fs::write(&selected_path, "<template />\n").unwrap();
        let selected = Url::from_file_path(selected_path).unwrap();
        let state = ServerState::new();
        state.documents.open(
            importer.clone(),
            "<template />\n".to_string(),
            1,
            "vue".to_string(),
        );
        let document = CanonicalVirtualDocument {
            source_uri: importer.clone(),
            request_uri: vize_shared_lib::cstr!("{importer}.ts"),
            virtual_result: empty_projection(),
            dependencies: Vec::new(),
            materialized_sources: Vec::new(),
            session_project_roots: Vec::new(),
            source_catalogs: Vec::new(),
        };
        Self {
            directory,
            state,
            importer,
            selected,
            document,
        }
    }

    fn context(&self) -> IdeContext<'_> {
        IdeContext::new(&self.state, &self.importer, 0).expect("open importer")
    }
}

fn native(uri: &Url) -> LspLocation {
    LspLocation {
        uri: uri.to_string(),
        range: LspRange {
            start: LspPosition {
                line: 0,
                character: 2,
            },
            end: LspPosition {
                line: 0,
                character: 8,
            },
        },
    }
}

fn expected_location(uri: &Url) -> Value {
    json!({
        "uri": uri.as_str(),
        "range": {
            "start": { "line": 0, "character": 0 },
            "end": { "line": 0, "character": 0 }
        }
    })
}

#[test]
fn complete_module_mapping_refuses_a_closed_missing_identity_in_either_order() {
    let fixture = Fixture::new();
    let missing = Url::from_file_path(fixture.directory.path().join("Missing.vue")).unwrap();
    let context = fixture.context();
    for selected in [
        vec![native(&fixture.selected), native(&missing)],
        vec![native(&missing), native(&fixture.selected)],
    ] {
        assert_eq!(
            serde_json::to_value(module_definition_from_native(
                &context,
                &fixture.document,
                &selected,
                ModuleLocationMapping::Complete,
            ))
            .unwrap(),
            Value::Null,
        );
        assert_eq!(
            serde_json::to_value(module_definition_from_native(
                &context,
                &fixture.document,
                &selected,
                ModuleLocationMapping::Accessible,
            ))
            .unwrap(),
            expected_location(&fixture.selected),
        );
    }
}

#[test]
fn complete_module_mapping_refuses_an_existing_unindexed_private_identity() {
    let mut fixture = Fixture::new();
    let private = fixture.directory.path().join("private-session");
    std::fs::create_dir(&private).unwrap();
    let unknown = private.join("__vize_missing_module.d.ts");
    std::fs::write(&unknown, "declare const hidden: unknown;\n").unwrap();
    fixture.document.session_project_roots.push(private);
    let unknown = Url::from_file_path(unknown).unwrap();
    let selected = vec![native(&fixture.selected), native(&unknown)];
    let context = fixture.context();
    assert_eq!(
        serde_json::to_value(module_definition_from_native(
            &context,
            &fixture.document,
            &selected,
            ModuleLocationMapping::Complete,
        ))
        .unwrap(),
        Value::Null,
    );
    assert_eq!(
        serde_json::to_value(module_definition_from_native(
            &context,
            &fixture.document,
            &selected,
            ModuleLocationMapping::Accessible,
        ))
        .unwrap(),
        expected_location(&fixture.selected),
    );
}

#[test]
fn complete_module_mapping_keeps_synthetic_materialized_aliases_and_deduplicates_after_mapping() {
    let mut fixture = Fixture::new();
    let shadow = fixture.directory.path().join("Selected.d.vue.ts");
    std::fs::write(&shadow, "export { default } from './Selected.vue';\n").unwrap();
    let shadow = Url::from_file_path(shadow).unwrap();
    fixture
        .document
        .materialized_sources
        .push(CanonicalMaterializedSource {
            source_uri: fixture.selected.clone(),
            source: "<template />\n".into(),
            request_uri: vize_shared_lib::cstr!("{shadow}"),
            virtual_result: empty_projection(),
            mapping_kind: vize_typechecker_session::CorsaMaterializedMappingKind::Synthetic,
        });
    let context = fixture.context();
    assert!(
        crate::ide::corsa_support::map_canonical_corsa_location(
            &context,
            &fixture.document,
            &native(&shadow),
        )
        .is_none(),
        "synthetic coordinates cannot supply an authored location"
    );
    assert_eq!(
        serde_json::to_value(module_definition_from_native(
            &context,
            &fixture.document,
            &[native(&shadow), native(&fixture.selected)],
            ModuleLocationMapping::Complete,
        ))
        .unwrap(),
        expected_location(&fixture.selected),
    );
}

#[test]
fn complete_module_mapping_preserves_two_distinct_authored_identities() {
    let fixture = Fixture::new();
    let augmentation = fixture.directory.path().join("Augmentation.ts");
    std::fs::write(&augmentation, "export {};\n").unwrap();
    let augmentation = Url::from_file_path(augmentation).unwrap();
    let context = fixture.context();
    let selected = [native(&fixture.selected), native(&augmentation)];
    for mapping in [
        ModuleLocationMapping::Accessible,
        ModuleLocationMapping::Complete,
    ] {
        assert_eq!(
            serde_json::to_value(module_definition_from_native(
                &context,
                &fixture.document,
                &selected,
                mapping,
            ))
            .unwrap(),
            json!([
                expected_location(&augmentation),
                expected_location(&fixture.selected)
            ]),
        );
    }
}
