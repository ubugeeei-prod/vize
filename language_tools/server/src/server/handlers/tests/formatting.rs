//! Gate tests for the three formatting handlers.
//!
//! `formatting`, `range_formatting` and `on_type_formatting` all reach the same
//! SFC formatter, so they share the same two gates: the `formatting` feature
//! flag, and the standalone-HTML exclusion. The formatting *behaviour* is
//! covered where it lives — `server::format::range` and
//! `server::format::on_type` — so these tests only prove the routing.

use super::*;
use tower_lsp::lsp_types::DocumentOnTypeFormattingParams;

#[cfg(feature = "glyph")]
mod bind_style_policy;
#[cfg(feature = "glyph")]
mod import_sorting;
#[cfg(feature = "glyph")]
mod on_style_policy;
#[cfg(feature = "glyph")]
mod slot_style_policy;

const STANDALONE_HTML: &str = "<!DOCTYPE html>\n<html><body>\n<div   v-scope=\"{ count: 0 }\" >{{ count }}</div>\n</body></html>\n";
const SFC: &str = "<template>\n<div>hello</div>\n</template>\n";

pub(super) fn formatting_params(uri: Url) -> DocumentFormattingParams {
    DocumentFormattingParams {
        text_document: TextDocumentIdentifier { uri },
        options: FormattingOptions::default(),
        work_done_progress_params: WorkDoneProgressParams::default(),
    }
}

fn range_params(uri: Url) -> DocumentRangeFormattingParams {
    DocumentRangeFormattingParams {
        text_document: TextDocumentIdentifier { uri },
        range: Range::new(Position::new(0, 0), Position::new(0, 1)),
        options: FormattingOptions::default(),
        work_done_progress_params: WorkDoneProgressParams::default(),
    }
}

fn on_type_params(uri: Url) -> DocumentOnTypeFormattingParams {
    DocumentOnTypeFormattingParams {
        text_document_position: TextDocumentPositionParams {
            text_document: TextDocumentIdentifier { uri },
            position: Position::new(2, 1),
        },
        ch: "}".to_string(),
        options: FormattingOptions::default(),
    }
}

/// A server with `formatting` on and `uri` open with `source`.
fn server_with(uri: &Url, source: &str, language: &str) -> LspService<MaestroServer> {
    let (service, _socket) = LspService::new(MaestroServer::new);
    let server = service.inner();
    server
        .state
        .apply_lsp_initialization_options(Some(&serde_json::json!({ "formatting": true })));
    server
        .state
        .documents
        .open(uri.clone(), source.to_string(), 1, language.to_string());
    service
}

#[test]
fn every_formatting_handler_declines_standalone_html() {
    let uri = Url::parse("file:///index.html").unwrap();
    let service = server_with(&uri, STANDALONE_HTML, "html");
    let server = service.inner();

    // Running the SFC formatter over a petite-vue page corrupts it, so all
    // three commands must decline rather than emit edits (#1393).
    assert_eq!(
        futures::executor::block_on(server.formatting(formatting_params(uri.clone()))).unwrap(),
        None
    );
    assert_eq!(
        futures::executor::block_on(server.range_formatting(range_params(uri.clone()))).unwrap(),
        None
    );
    assert_eq!(
        futures::executor::block_on(server.on_type_formatting(on_type_params(uri))).unwrap(),
        None
    );
}

/// Guard against the standalone-HTML gate over-matching.
#[cfg(feature = "glyph")]
#[test]
fn sfc_formatting_still_runs() {
    let uri = Url::parse("file:///App.vue").unwrap();
    let service = server_with(&uri, SFC, "vue");
    let server = service.inner();

    let edits =
        futures::executor::block_on(server.formatting(formatting_params(uri.clone()))).unwrap();
    assert_eq!(
        edits,
        Some(vec![TextEdit {
            range: Range::new(Position::new(0, 0), Position::new(3, 0)),
            // The formatter indents the block while preserving the authored
            // text boundary, and still returns a whole-document edit.
            new_text: "<template>\n  <div>hello</div>\n</template>\n".to_string(),
        }])
    );
}

#[cfg(feature = "glyph")]
#[test]
fn vue2_project_formatting_preserves_filter_names_for_document_range_and_on_type() {
    for version in ["2", "2.7"] {
        let source = "<template>\n<p>{{message|format-date('en')}}</p>\n</template>\n";
        let expected = "<template>\n  <p>{{ message | format-date(\"en\") }}</p>\n</template>\n";
        let uri = Url::parse("file:///App.vue").unwrap();
        let service = server_with(&uri, source, "vue");
        let server = service.inner();
        let project = tempfile::tempdir().unwrap();
        std::fs::write(
            project.path().join("vite.config.mjs"),
            vize_shared_lib::cstr!(
                "export default {{ vue: {} }};",
                serde_json::json!({"version":version, "languageServer": {"formatting": true}})
            )
            .as_bytes(),
        )
        .unwrap();
        server.state.load_workspace_config(project.path());

        let edits = futures::executor::block_on(server.formatting(formatting_params(uri.clone())))
            .unwrap()
            .unwrap();
        assert_eq!(edits.len(), 1);
        assert_eq!(edits[0].new_text.as_bytes(), expected.as_bytes());
        let mut params = range_params(uri.clone());
        params.range = Range::new(Position::new(1, 0), Position::new(1, 35));
        let edits = futures::executor::block_on(server.range_formatting(params))
            .unwrap()
            .unwrap();
        assert_eq!(edits.len(), 1);
        assert_eq!(
            edits[0].new_text.as_str(),
            "\n  <p>{{ message | format-date(\"en\") }}</p>\n"
        );

        // The chain is already canonical; on-type changes only its indentation.
        server.state.documents.open(
            uri.clone(),
            expected.replace("  <p>", "<p>"),
            2,
            "vue".to_string(),
        );
        let mut params = on_type_params(uri);
        params.text_document_position.position = Position::new(1, 0);
        let edits = futures::executor::block_on(server.on_type_formatting(params))
            .unwrap()
            .unwrap();
        assert_eq!(
            edits,
            vec![TextEdit {
                range: Range::new(Position::new(1, 0), Position::new(1, 0)),
                new_text: "  ".to_string()
            }]
        );
    }
}

#[test]
fn formatting_handlers_are_gated_off_without_project_configuration() {
    let uri = Url::parse("file:///App.vue").unwrap();
    let (service, _socket) = LspService::new(MaestroServer::new);
    let server = service.inner();
    server
        .state
        .documents
        .open(uri.clone(), SFC.to_string(), 1, "vue".to_string());

    assert_eq!(
        futures::executor::block_on(server.formatting(formatting_params(uri.clone()))).unwrap(),
        None
    );
    assert_eq!(
        futures::executor::block_on(server.range_formatting(range_params(uri.clone()))).unwrap(),
        None
    );
    assert_eq!(
        futures::executor::block_on(server.on_type_formatting(on_type_params(uri))).unwrap(),
        None
    );
}

#[cfg(feature = "glyph")]
#[test]
fn tsrx_modules_format_whole_and_decline_ranges() {
    let uri = Url::parse("file:///Badge.tsrx").unwrap();
    let source = "export function Badge({text}:{text:string}) @{\n\t<span class='badge'>{ text }</span>\n}\n";
    let service = server_with(&uri, source, "tsrx");
    let server = service.inner();

    assert_eq!(
        futures::executor::block_on(server.formatting(formatting_params(uri.clone()))).unwrap(),
        Some(vec![TextEdit {
            range: Range::new(Position::new(0, 0), Position::new(3, 0)),
            new_text: "export function Badge({ text }: { text: string }) @{\n  <span class='badge'>{text}</span>\n}\n".to_string(),
        }])
    );
    assert_eq!(
        futures::executor::block_on(server.range_formatting(range_params(uri.clone()))).unwrap(),
        None
    );
    assert_eq!(
        futures::executor::block_on(server.on_type_formatting(on_type_params(uri.clone())))
            .unwrap(),
        None
    );

    let broken = Url::parse("file:///Broken.tsrx").unwrap();
    let service = server_with(&broken, "export function A() @{\n\t<div>\n}\n", "tsrx");
    assert_eq!(
        futures::executor::block_on(service.inner().formatting(formatting_params(broken))).unwrap(),
        None
    );
}
