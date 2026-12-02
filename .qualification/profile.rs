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
    if std::env::var_os("VIZE_HELPER_ONLY").is_none() {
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
                .find(|d| {
                    d.code == Some(NumberOrString::String("script/define-macros-order".into()))
                })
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
    checked_workspace_edit_batches();
}

fn checked_workspace_edit_batches() {
    use super::versioned_lint_edits::{LintEditStamp, workspace_edit};
    for large in [false, true] {
        let source = if large {
            format!("{SOURCE}{}", "\n".repeat(10_000))
        } else {
            SOURCE.to_owned()
        };
        let state = ServerState::new();
        let uri = Url::parse("file:///WorkspaceBatch.vue").unwrap();
        state
            .documents
            .open(uri.clone(), source.clone(), 7, "vue".into());
        let ctx = IdeContext::new(&state, &uri, 0).unwrap();
        let document = state.documents.get(&uri).unwrap();
        let stamp = LintEditStamp {
            revision: document.revision(),
            version: document.version,
        };
        drop(document);
        let copied = source.clone();
        for copy_body in [false, true] {
            let body = if copy_body {
                copied.as_str()
            } else {
                ctx.content.as_str()
            };
            for count in [0usize, 1, 2, 3, 16, 128] {
                assert!(count * 2 <= source.len());
                let edits: Vec<_> = (0..count)
                    .map(|index| {
                        vize_patina::TextEdit::replace(
                            (index * 2) as u32,
                            (index * 2 + 1) as u32,
                            "x",
                        )
                    })
                    .collect();
                let request = || {
                    workspace_edit(
                        black_box(&ctx),
                        stamp,
                        black_box(body),
                        0,
                        black_box(&edits),
                    )
                };
                assert!(request().is_some());
                for _ in 0..16 {
                    black_box(request());
                }
                let calls = if count > 16 {
                    128
                } else if count >= 3 {
                    2048
                } else {
                    32768
                };
                let started = Instant::now();
                for _ in 0..calls {
                    black_box(request());
                }
                let total_ns = started.elapsed().as_nanos();
                let size = if large { "large" } else { "short" };
                let ownership = if copy_body { "copied" } else { "borrowed" };
                eprintln!(
                    "EDIT_BATCH size={size} body={ownership} edits={count} calls={calls} total_ns={total_ns}"
                );
            }
        }
    }
}
