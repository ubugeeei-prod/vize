//! Ordinary JSX tool scopes; this does not select Native retained callbacks.
#![cfg(feature = "maestro")]
#![expect(clippy::expect_used, reason = "fixture assertions fail by panicking")]
#![expect(
    clippy::disallowed_types,
    reason = "Corsa-backed services take Arc<CorsaBridge>"
)]

use std::path::{Path, PathBuf};
use std::sync::Arc;

use lsp_types::Position;
use serde::Deserialize;
use serde_json::Value;
use url::Url;
use vize_language_server::ide::jsx::{JsxReferencesService, JsxService};
use vize_language_server::ide::{IdeContext, position_to_offset};
use vize_language_server::server::ServerState;
use vize_typechecker::{CorsaBridge, CorsaBridgeConfig};

const SOURCE: &str = include_str!(
    "../../../tests/_fixtures/differential/lsp/jsx-classic-map-scope-control-12477/Scope.jsx.txt"
);
const CONFIG: &str = include_str!(
    "../../../tests/_fixtures/differential/lsp/jsx-classic-map-scope-control-12477/tsconfig.json.txt"
);
const VITE: &str = include_str!(
    "../../../tests/_fixtures/differential/lsp/jsx-classic-map-scope-control-12477/vite.config.mjs.txt"
);
const REFERENCES: &str = include_str!(
    "../../../tests/_fixtures/differential/lsp/jsx-classic-map-scope-control-12477/references.expected.json"
);
const DEFINITION: &str = include_str!(
    "../../../tests/_fixtures/differential/lsp/jsx-classic-map-scope-control-12477/definition.expected.json"
);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Context {
    include_declaration: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Parameters {
    position: Position,
    context: Context,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reference {
    params: Parameters,
    result: Vec<Value>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Definition {
    position: Position,
    result: Value,
}

fn corsa(workspace: &Path) -> PathBuf {
    assert!(
        std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_none(),
        "the dedicated navigation control requires a real Corsa runtime"
    );
    if let Some(path) = std::env::var_os("VIZE_TEST_TSGO_PATH") {
        return path.into();
    }
    vize_carton::corsa_resolver::resolve_corsa_executable(
        vize_carton::corsa_resolver::CorsaResolveRequest {
            project_root: Some(workspace),
            ..Default::default()
        },
    )
    .expect("the dedicated navigation control requires an installed Corsa runtime")
}

#[test]
fn classic_map_scope_control_preserves_complete_authored_navigation() {
    let repository = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let corsa_path = corsa(&repository);
    vize_language_server::runtime::block_on(async {
        let temporary = tempfile::tempdir().expect("scope control workspace");
        let root = temporary.path().canonicalize().expect("physical workspace");
        for (name, bytes) in [
            ("Scope.jsx", SOURCE),
            ("tsconfig.json", CONFIG),
            ("vite.config.mjs", VITE),
        ] {
            std::fs::write(root.join(name), bytes).expect("authored fixture bytes");
        }
        let uri = Url::from_file_path(root.join("Scope.jsx")).expect("authored URI");
        let state = ServerState::new();
        state.set_workspace_root(root.clone());
        state.load_workspace_config(&root);
        state.documents.open(
            uri.clone(),
            SOURCE.to_owned(),
            1,
            "javascriptreact".to_owned(),
        );
        let bridge = Arc::new(CorsaBridge::with_config(CorsaBridgeConfig {
            corsa_path: Some(corsa_path),
            working_dir: Some(root.clone()),
            ..Default::default()
        }));
        bridge.spawn().await.expect("real Corsa session");
        let workspace_uri = Url::from_directory_path(&root).expect("workspace URI");
        let materialize = |json: &str| json.replace("${workspace}/", workspace_uri.as_str());
        let references: Vec<Reference> =
            serde_json::from_str(&materialize(REFERENCES)).expect("complete reference vectors");
        assert_eq!(
            references.len(),
            8,
            "four identities, both declaration modes"
        );
        for row in references {
            let position = row.params.position;
            let offset = position_to_offset(SOURCE, position.line, position.character)
                .expect("authored reference cursor");
            let ctx = IdeContext::new(&state, &uri, offset).expect("open JSX context");
            let actual = JsxReferencesService::references(
                &ctx,
                row.params.context.include_declaration,
                Some(bridge.clone()),
            )
            .await;
            assert_eq!(
                serde_json::to_value(actual).expect("complete reference response"),
                serde_json::to_value(row.result).expect("complete authored locations")
            );
        }
        let definition: Definition =
            serde_json::from_str(&materialize(DEFINITION)).expect("complete definition response");
        let offset = position_to_offset(
            SOURCE,
            definition.position.line,
            definition.position.character,
        )
        .expect("authored definition cursor");
        let ctx = IdeContext::new(&state, &uri, offset).expect("open JSX context");
        assert_eq!(
            serde_json::to_value(JsxService::definition(&ctx, Some(bridge.clone())).await)
                .expect("whole definition response"),
            serde_json::to_value(definition.result).expect("authored definition")
        );
        bridge.shutdown().await.expect("Corsa session shutdown");
    });
}
