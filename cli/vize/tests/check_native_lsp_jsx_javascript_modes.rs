//! An open `.jsx` file always answers hover, and publishes diagnostics only
//! when TypeScript's options check it.
#![cfg(feature = "maestro")]
#![expect(clippy::expect_used, reason = "fixture assertions fail by panicking")]
#![expect(
    clippy::disallowed_types,
    reason = "Corsa-backed services take Arc<CorsaBridge>"
)]

use std::sync::Arc;

use url::Url;
use vize_language_server::ide::IdeContext;
use vize_language_server::ide::jsx::JsxService;
use vize_language_server::server::ServerState;
use vize_shared_lib::cstr;
use vize_typechecker::{CorsaBridge, CorsaBridgeConfig};

const SOURCE: &str = "/** @param {string} name */
export const greet = (name) => <p>{name.missing}</p>;
export const loose = (value) => <p>{value}</p>;
";

/// Compiler options, the leading pragma, and whether the file is checked.
const MODES: &[(&str, &str, bool)] = &[
    (r#""allowJs": true, "checkJs": true,"#, "", true),
    (r#""allowJs": true,"#, "// @ts-check\n", true),
    (r#""allowJs": true,"#, "", false),
    (r#""allowJs": true, "checkJs": false,"#, "", false),
    (
        r#""allowJs": true, "checkJs": true,"#,
        "// @ts-nocheck\n",
        false,
    ),
    (r#""allowJs": false,"#, "", false),
    (r#""allowJs": false,"#, "// @ts-check\n", false),
    ("", "", false),
];

#[test]
fn hover_reads_jsdoc_types_and_diagnostics_follow_the_options() {
    assert!(
        std::env::var_os("VIZE_TEST_DISABLE_TSGO").is_none(),
        "the editor modes require a real Corsa runtime"
    );
    let repository = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let corsa_path = std::env::var_os("VIZE_TEST_TSGO_PATH")
        .map(Into::into)
        .or_else(|| {
            vize_carton::corsa_resolver::resolve_corsa_executable(
                vize_carton::corsa_resolver::CorsaResolveRequest {
                    project_root: Some(&repository),
                    ..Default::default()
                },
            )
            .ok()
        })
        .expect("the editor modes require an installed Corsa runtime");

    vize_language_server::runtime::block_on(async {
        for &(options, pragma, checked) in MODES {
            let mode = cstr!("{options} {pragma}");
            let temporary = tempfile::tempdir().expect("workspace");
            let root = temporary.path().canonicalize().expect("physical workspace");
            let source = cstr!("{pragma}{SOURCE}");
            let config = cstr!(
                r#"{{ "compilerOptions": {{ {options} "strict": true, "target": "ES2022",
"module": "ESNext", "moduleResolution": "Bundler", "jsx": "preserve", "types": [],
"noEmit": true }}, "include": ["*"] }}"#
            );
            std::fs::write(root.join("Library.jsx"), source.as_str()).expect("module");
            std::fs::write(root.join("tsconfig.json"), config.as_str()).expect("config");
            let uri = Url::from_file_path(root.join("Library.jsx")).expect("authored URI");
            let state = ServerState::new();
            state.set_workspace_root(root.clone());
            state.load_workspace_config(&root);
            state.documents.open(
                uri.clone(),
                source.as_str().to_owned(),
                1,
                "javascriptreact".to_owned(),
            );
            let bridge = Arc::new(CorsaBridge::with_config(CorsaBridgeConfig {
                corsa_path: Some(corsa_path.clone()),
                working_dir: Some(root.clone()),
                ..Default::default()
            }));
            bridge.spawn().await.expect("real Corsa session");

            let offset = source.find("name.missing").expect("hover target");
            let ctx = IdeContext::new(&state, &uri, offset).expect("open JSX context");
            let hover = JsxService::hover(&ctx, Some(bridge.clone())).await;
            let hover = serde_json::to_value(hover).expect("hover response");
            // The quick-info line inside the hover's TypeScript block.
            let signature = hover["contents"]["value"]
                .as_str()
                .and_then(|text| text.lines().nth(1));
            assert_eq!(
                signature,
                Some("(parameter) name: string"),
                "{mode}: {hover}"
            );

            let published = JsxService::diagnostics(&ctx, Some(bridge.clone()))
                .await
                .into_iter()
                .map(|diagnostic| {
                    let code = serde_json::to_value(diagnostic.code).expect("diagnostic code");
                    (diagnostic.range.start.line, code)
                })
                .collect::<Vec<_>>();
            let line = pragma.lines().count() as u32;
            let expected = if checked {
                vec![
                    (line + 1, serde_json::json!(2339)),
                    (line + 2, serde_json::json!(7006)),
                ]
            } else {
                Vec::new()
            };
            assert_eq!(published, expected, "{mode}");
            bridge.shutdown().await.expect("Corsa session shutdown");
        }
    });
}
