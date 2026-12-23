//! What an open TSX file reports for source the parser rejects and for a
//! component that misses a required prop.
#![expect(clippy::expect_used, reason = "tests assert by panicking")]

use super::DiagnosticService;
use super::editor_pinned_case_fixture::{open_case, read};
use crate::server::ServerState;
use serde_json::json;
use tower_lsp::lsp_types::Url;

const CASE: &str = "jsx-actionable-diagnostics";

fn published(state: &ServerState, uri: &Url) -> Vec<serde_json::Value> {
    crate::runtime::block_on(DiagnosticService::collect_async(state, uri))
        .into_iter()
        .map(|diagnostic| {
            let (start, end) = (diagnostic.range.start, diagnostic.range.end);
            json!([
                diagnostic.source,
                diagnostic.code,
                diagnostic.message,
                [start.line, start.character, end.line, end.character],
            ])
        })
        .collect()
}

#[test]
fn unparsed_source_reports_only_its_syntax_error() {
    let options = json!({ "lint": false, "ecosystem": false, "typecheck": true });
    let Some((_dir, state, uri)) = open_case(CASE, &options) else {
        return;
    };
    assert!(state.jsx_typecheck_enabled());
    assert_eq!(
        published(&state, &uri),
        [json!([
            "vize/jsx",
            null,
            "Expected `>` but found `)`",
            [6, 0, 6, 1]
        ])]
    );
}

#[test]
fn a_component_without_its_required_prop_names_the_prop() {
    let options = json!({ "lint": false, "ecosystem": false, "typecheck": true });
    let Some((_dir, state, entry)) = open_case(CASE, &options) else {
        return;
    };
    let uri = entry.join("Card.tsx").expect("sibling URI");
    let source = read(CASE, "Card.tsx.txt");
    state
        .documents
        .open(uri.clone(), source, 1, "typescriptreact".into());
    assert_eq!(
        published(&state, &uri),
        [json!([
            "vize/types",
            2345,
            "Missing required prop `size`.",
            [7, 44, 7, 48]
        ])]
    );
}

/// The checker starts on demand, so a file that never asks it must not be
/// told that it is unavailable.
#[test]
fn only_checked_files_ask_the_type_checker() {
    let dir = tempfile::tempdir().expect("workspace");
    let asks = |jsx_typecheck: bool| {
        std::fs::write(
            dir.path().join("vite.config.mjs"),
            vize_l0::cstr!(
                "export default {{ vue: {{ typeChecker: {{ jsxTypecheck: {jsx_typecheck} }}, languageServer: {{ typecheck: true }} }} }};"
            )
            .as_bytes(),
        )
        .expect("config");
        let state = ServerState::new();
        state.load_workspace_config(dir.path());
        ["App.vue", "main.ts", "Card.tsx", "Card.jsx", "index.html"].map(|file| {
            let uri = Url::from_file_path(dir.path().join(file)).expect("URI");
            state.requests_type_diagnostics(&uri)
        })
    };
    assert_eq!(asks(true), [true, true, true, true, false]);
    assert_eq!(asks(false), [true, true, false, false, false]);
}
