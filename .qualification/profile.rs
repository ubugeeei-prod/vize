//! Identical test-only observer grafted onto both exact source builds.
use super::{CodeActionService, IdeContext};
use crate::{
    ide::{DiagnosticService, position_to_offset},
    server::ServerState,
};
use std::{hint::black_box, time::Instant};
use tower_lsp::lsp_types::{CodeActionOrCommand, NumberOrString, Url};

const SOURCE: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/script-lint-code-actions-9909/App.vue.txt"
));

#[test]
#[ignore = "paired exact-source optimized action measurement"]
fn script_suppression_action_batch() {
    for crlf in [false, true] {
        let source = if crlf {
            SOURCE.replace('\n', "\r\n")
        } else {
            SOURCE.to_owned()
        };
        let directory = crate::test_support::tempdir().unwrap();
        std::fs::write(directory.path().join("vite.config.mjs"), r#"export default { vue: { linter: { preset: "opinionated" }, languageServer: { lint: true, codeActions: true } } };"#).unwrap();
        let state = ServerState::new();
        state.load_lsp_config(directory.path());
        state.apply_lsp_initialization_options(Some(
            &serde_json::json!({"editor":true,"lint":true,"codeActions":true,"typecheck":false}),
        ));
        let uri = Url::from_file_path(directory.path().join("App.vue")).unwrap();
        state
            .documents
            .open(uri.clone(), source.clone(), 7, "vue".into());
        let diagnostics = DiagnosticService::collect(&state, &uri);
        let diagnostic = diagnostics
            .iter()
            .find(|d| d.code == Some(NumberOrString::String("script/define-macros-order".into())))
            .expect("real configured script diagnostic");
        let offset = position_to_offset(
            &source,
            diagnostic.range.start.line,
            diagnostic.range.start.character,
        )
        .unwrap();
        let ctx = IdeContext::new(&state, &uri, offset).unwrap();
        let document = state.documents.get(&uri).unwrap();
        let revision = document.revision();
        let version = document.version;
        drop(document);
        for versioned in [false, true] {
            let request = || {
                if versioned {
                    CodeActionService::code_actions_for_snapshot(
                        black_box(&ctx),
                        diagnostic.range,
                        std::slice::from_ref(diagnostic),
                        revision,
                        version,
                    )
                } else {
                    CodeActionService::code_actions_for_diagnostics(
                        black_box(&ctx),
                        diagnostic.range,
                        std::slice::from_ref(diagnostic),
                    )
                }
            };
            let actions = request();
            assert!(actions.iter().any(|a| matches!(a,CodeActionOrCommand::CodeAction(a) if a.title=="Suppress with eslint-disable-next-line (script/define-macros-order)")));
            for _ in 0..16 {
                black_box(request());
            }
            const CALLS: u32 = 128;
            let started = Instant::now();
            for _ in 0..CALLS {
                black_box(request());
            }
            let total_ns = started.elapsed().as_nanos();
            let scenario = match (crlf, versioned) {
                (false, false) => "lf-legacy",
                (false, true) => "lf-versioned",
                (true, false) => "crlf-legacy",
                (true, true) => "crlf-versioned",
            };
            eprintln!("ACTION_BATCH scenario={scenario} calls={CALLS} total_ns={total_ns}");
        }
    }
}
