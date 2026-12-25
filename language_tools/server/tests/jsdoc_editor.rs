//! The editor must retain JavaScript JSDoc semantics in its native projection.
#![cfg(feature = "native")]
#![expect(
    clippy::panic,
    clippy::expect_used,
    clippy::unwrap_used,
    reason = "tests assert by panicking"
)]

use std::path::PathBuf;

use tower_lsp::lsp_types::{HoverContents, NumberOrString, Url};
use vize_language_server::ide::{DiagnosticService, HoverService, IdeContext};
use vize_language_server::server::ServerState;
use vize_shared_lib::cstr;

fn tsgo() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("VIZE_TEST_TSGO_PATH") {
        return Some(path.into());
    }
    let required = std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_some_and(|value| value == "1");
    if std::env::var_os("VIZE_TEST_DISABLE_TSGO")
        .is_some_and(|value| !value.is_empty() && value != "false")
    {
        assert!(!required, "incompatible tsgo test flags");
        return None;
    }
    let workspace = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    match vize_corsa::resolver::resolve_corsa_executable(
        vize_corsa::resolver::CorsaResolveRequest {
            project_root: Some(&workspace),
            ..Default::default()
        },
    ) {
        Ok(path) => Some(path),
        Err(error) => {
            assert!(
                !required && std::env::var_os("CI").is_none(),
                "tsgo-backed test has no tsgo binary: {error:?}"
            );
            None
        }
    }
}

const CLEAN: &str = "<script setup>\n/** @param {number} amount */\nconst format = (amount) => amount.toFixed(2)\nformat(42)\n</script>\n";
const BROKEN: &str = "<script setup>\n/** @param {number} amount */\nconst format = (amount) => amount.missing()\nformat('wrong')\n</script>\n";

async fn check_case(source: &str, check_js: bool, expected_codes: &[i32], tsgo: &std::path::Path) {
    let root = std::env::temp_dir();
    let root = tempfile::tempdir_in(root.canonicalize().unwrap_or(root)).unwrap();
    std::fs::write(
        root.path().join("vite.config.mjs"),
        cstr!(
            "export default {{ vue: {} }};",
            serde_json::json!({
                "typeChecker": { "corsaPath": tsgo.to_string_lossy() }
            })
        )
        .as_bytes(),
    )
    .unwrap();
    std::fs::write(
        root.path().join("tsconfig.json"),
        serde_json::to_string(&serde_json::json!({
            "compilerOptions": {
                "strict": true, "allowJs": true, "checkJs": check_js,
                "target": "ESNext", "module": "ESNext", "moduleResolution": "Bundler",
                "noEmit": true, "types": []
            },
            "include": ["*.vue", "*.ts"]
        }))
        .unwrap(),
    )
    .unwrap();
    std::fs::write(root.path().join("types.ts"), "export type Amount = number;").unwrap();
    let path = root.path().join("App.vue");
    std::fs::write(&path, source).unwrap();
    let uri = Url::from_file_path(path).unwrap();
    let state = ServerState::new();
    state.apply_lsp_initialization_options(Some(&serde_json::json!({
        "lint": false, "ecosystem": false, "typecheck": true
    })));
    state.set_workspace_root(root.path().to_path_buf());
    state
        .documents
        .open(uri.clone(), source.to_owned(), 1, "vue".to_owned());
    state.update_virtual_docs(&uri, source);
    state.load_workspace_config(root.path());

    let offset = source.find("(amount)").unwrap() + 3;
    let ctx = IdeContext::new(&state, &uri, offset).unwrap();
    let bridge = state.get_corsa_bridge().await.expect("native tsgo");
    let projected = bridge
        .open_vue_virtual_document(&uri.to_file_path().unwrap(), source, Default::default())
        .await
        .unwrap();
    assert_eq!(projected.virtual_suffix, ".js");
    let hover = HoverService::hover_with_corsa(&ctx, Some(bridge.clone()))
        .await
        .unwrap();
    let range = hover.range.unwrap();
    let start = source.find("(amount)").unwrap() + 1;
    let line = source
        .get(..start)
        .unwrap()
        .bytes()
        .filter(|&byte| byte == b'\n')
        .count() as u32;
    assert_eq!(
        (
            range.start.line,
            range.start.character,
            range.end.line,
            range.end.character
        ),
        (line, 16, line, 22)
    );
    let HoverContents::Markup(hover) = hover.contents else {
        panic!("expected native markup hover");
    };
    assert_eq!(
        hover.value,
        "```typescript\n(parameter) amount: number\n```"
    );

    let diagnostics = DiagnosticService::collect_async(&state, &uri).await;
    let mut codes = diagnostics
        .iter()
        .map(|diagnostic| match diagnostic.code {
            Some(NumberOrString::Number(code)) => code,
            _ => panic!("unexpected non-TypeScript diagnostic: {diagnostic:?}"),
        })
        .collect::<Vec<_>>();
    codes.sort_unstable();
    assert_eq!(codes, expected_codes, "{diagnostics:?}");
    if expected_codes == [2339, 2345] {
        for diagnostic in diagnostics {
            let expected = match diagnostic.code {
                Some(NumberOrString::Number(2339)) => (line, 34, line, 41),
                Some(NumberOrString::Number(2345)) => (line + 1, 7, line + 1, 14),
                _ => panic!("unexpected diagnostic: {diagnostic:?}"),
            };
            let range = diagnostic.range;
            assert_eq!(
                (
                    range.start.line,
                    range.start.character,
                    range.end.line,
                    range.end.character
                ),
                expected
            );
        }
    }
    if source == CLEAN {
        let typed = CLEAN
            .replace("<script setup>", "<script setup lang=\"ts\">")
            .replace("(amount)", "(amount: number)");
        let source_path = uri.to_file_path().unwrap();
        let typed_document = bridge
            .open_vue_virtual_document(&source_path, &typed, Default::default())
            .await
            .unwrap();
        assert_eq!(typed_document.virtual_suffix, ".ts");
        let restored = bridge
            .open_vue_virtual_document(&source_path, CLEAN, Default::default())
            .await
            .unwrap();
        assert_eq!(restored.virtual_suffix, ".js");
        assert_eq!(restored.code, projected.code);
    }
}

#[test]
fn native_editor_uses_jsdoc_types_and_check_js_policy() {
    let Some(tsgo) = tsgo() else {
        return;
    };
    vize_language_server::runtime::block_on(async {
        check_case(CLEAN, true, &[], &tsgo).await;
        check_case(BROKEN, true, &[2339, 2345], &tsgo).await;
        check_case(BROKEN, false, &[], &tsgo).await;
        let checked = BROKEN.replace("<script setup>\n", "<script setup>\n// @ts-check\n");
        check_case(&checked, false, &[2339, 2345], &tsgo).await;
        let unchecked = BROKEN.replace("<script setup>\n", "<script setup>\n// @ts-nocheck\n");
        check_case(&unchecked, true, &[], &tsgo).await;
        let imported = CLEAN.replace("{number}", "{import('./types').Amount}");
        check_case(&imported, true, &[], &tsgo).await;
    });
}
