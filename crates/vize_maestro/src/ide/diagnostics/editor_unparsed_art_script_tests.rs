//! Native diagnostics for an art file whose script is being typed.

use super::editor_pinned_case_fixture::open_case;
use super::{DiagnosticService, sources};
use tower_lsp::lsp_types::{NumberOrString, Position, Range};

const CASE: &str = "unparsed-art-script-syntax";

#[test]
fn an_unfinished_art_script_reports_its_syntax_error_alone() {
    let options = serde_json::json!({ "editor": true, "lint": false, "typecheck": true });
    let Some((_dir, state, uri)) = open_case(CASE, &options) else {
        return;
    };
    let diagnostics = crate::runtime::block_on(DiagnosticService::collect_async(&state, &uri));
    let rows: Vec<_> = diagnostics
        .iter()
        .map(|diagnostic| {
            (
                diagnostic.source.as_deref(),
                diagnostic.code.clone(),
                diagnostic.message.as_str(),
                diagnostic.range,
            )
        })
        .collect();
    // Not TS2307 on the `./label` import, which exists.
    assert_eq!(
        rows,
        [(
            Some(sources::TYPE_CHECKER),
            Some(NumberOrString::Number(1109)),
            "Expression expected.",
            Range::new(Position::new(2, 22), Position::new(2, 23)),
        )]
    );
}

#[test]
fn the_script_parser_reports_first() {
    let options = serde_json::json!({ "editor": true, "lint": false, "typecheck": true });
    let Some((_dir, state, uri)) = open_case(CASE, &options) else {
        return;
    };
    let diagnostics = DiagnosticService::collect(&state, &uri);
    let rows: Vec<_> = diagnostics
        .iter()
        .map(|diagnostic| (diagnostic.source.as_deref(), diagnostic.message.as_str()))
        .collect();
    assert_eq!(
        rows,
        [(
            Some(sources::SCRIPT_PARSER),
            "Script parse error: Unexpected token"
        )]
    );
}
