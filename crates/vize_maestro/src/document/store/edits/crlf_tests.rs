#![expect(clippy::unwrap_used, reason = "tests assert by panicking")]

use tower_lsp::lsp_types::{Diagnostic, Position, Range, TextDocumentContentChangeEvent, Url};

use super::super::DocumentStore;
use crate::ide::diagnostics::NativeFamily;

#[test]
fn a_carried_range_starts_at_line_end_when_an_edit_forms_crlf() {
    let source = include_str!(
        "../../../../../../tests/_fixtures/differential/lsp/crlf-carried-diagnostic-range/App.vue.txt"
    );
    let uri = Url::parse("file:///carried-crlf.vue").unwrap();
    let store = DocumentStore::new();
    store.open(uri.clone(), source.into(), 1, "vue".into());

    let start = Position::new(1, 30);
    assert_eq!(source.lines().nth(1).unwrap().encode_utf16().count(), 30);
    let range = Range::new(start, Position::new(2, 5));
    let diagnostic = Diagnostic {
        range,
        message: "cross-line".into(),
        ..Default::default()
    };
    assert!(store.carry_native(
        &uri,
        1,
        NativeFamily {
            diagnostics: vec![diagnostic.into()],
            owns_script_syntax: true,
        }
    ));
    assert!(store.apply_changes(
        &uri,
        vec![TextDocumentContentChangeEvent {
            range: Some(Range::new(start, start)),
            range_length: None,
            text: "\r".into(),
        }],
        2
    ));

    let family = store.carried_native(&uri, 2).unwrap();
    assert!(!family.owns_script_syntax);
    assert_eq!(family.diagnostics.len(), 1);
    assert_eq!(family.diagnostics.first().unwrap().diagnostic.range, range);
}
