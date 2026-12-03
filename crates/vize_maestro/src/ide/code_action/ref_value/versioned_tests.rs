use super::super::versioned_lint_edits::LintEditStamp;
use super::*;
use crate::server::ServerState;
use std::sync::Arc;
use tower_lsp::lsp_types::{TextDocumentContentChangeEvent, Url};

fn source(newline: &str, blanks: usize, unwrapping: bool) -> String {
    let mut text = newline.repeat(blanks);
    for line in [
        "<script setup lang=\"ts\">",
        "import { ref } from 'vue';",
        "const count = ref(0);",
        if unwrapping {
            "const icon = '🌸'; console.log(count.value);"
        } else {
            "const icon = '🌸'; console.log(count);"
        },
        "</script>",
        "<template><p>{{ count }}</p></template>",
    ] {
        text.push_str(line);
        text.push_str(newline);
    }
    text
}

fn cursor(source: &str, unwrapping: bool) -> usize {
    source
        .find(if unwrapping {
            "count.value);"
        } else {
            "count);"
        })
        .unwrap()
        + if unwrapping { 8 } else { 2 }
}

fn stamp(state: &ServerState, uri: &Url) -> LintEditStamp {
    let document = state.documents.get(uri).unwrap();
    LintEditStamp {
        revision: document.revision(),
        version: document.version,
    }
}

fn collect(
    ctx: &IdeContext,
    captured: Option<LintEditStamp>,
    unwrapping: bool,
) -> Vec<CodeActionOrCommand> {
    if unwrapping {
        CodeActionService::collect_unwrap_value(
            ctx,
            captured,
            #[cfg(feature = "experimental-setup-actions")]
            None,
        )
    } else {
        CodeActionService::collect_wrap_with_value(
            ctx,
            captured,
            #[cfg(feature = "experimental-setup-actions")]
            None,
        )
    }
}

fn expected(
    uri: &Url,
    line: u32,
    start: u32,
    version: Option<i32>,
    unwrapping: bool,
) -> serde_json::Value {
    let edits = serde_json::json!([{
        "range":{"start":{"line":line,"character":start},
            "end":{"line":line,"character":start + if unwrapping { 6 } else { 0 }}},
        "newText":if unwrapping { "" } else { ".value" }
    }]);
    let edit = match version {
        Some(version) => serde_json::json!({"documentChanges":[{
            "textDocument":{"uri":uri,"version":version},"edits":edits
        }]}),
        None => serde_json::json!({"changes":{(uri.as_str()):edits}}),
    };
    let mut action = serde_json::json!({
        "title":if unwrapping { "Unwrap `.value` from `count`" } else { "Wrap `count` with `.value`" },
        "kind":"quickfix","edit":edit
    });
    if !unwrapping {
        action["isPreferred"] = true.into();
    }
    serde_json::json!([action])
}

#[test]
fn ref_value_fixes_preserve_complete_legacy_and_versioned_utf16_packets() {
    // Bare CR remains in the original LF-only coordinate domain. The three
    // authored prefixes have 24,26,21 UTF-16 units, then the three CR units.
    for (newline, line, start) in [("\n", 3, 36), ("\r\n", 3, 36), ("\r", 0, 110)] {
        for unwrapping in [false, true] {
            let state = ServerState::new();
            let uri = Url::parse("file:///RefValue.vue").unwrap();
            let text = source(newline, 0, unwrapping);
            state
                .documents
                .open(uri.clone(), text.clone(), 7, "vue".into());
            state.update_virtual_docs(&uri, &text);
            let ctx = IdeContext::new(&state, &uri, cursor(&text, unwrapping)).unwrap();
            for captured in [None, Some(stamp(&state, &uri))] {
                assert_eq!(
                    serde_json::to_value(collect(&ctx, captured, unwrapping)).unwrap(),
                    expected(&uri, line, start, captured.map(|s| s.version), unwrapping)
                );
            }
            assert_eq!(state.documents.text(&uri).unwrap(), text);
        }
    }
}

#[test]
fn changed_closed_and_reopened_ref_value_snapshots_refuse_old_stamps_and_publish_fresh_packets() {
    for unwrapping in [false, true] {
        let state = ServerState::new();
        let uri = Url::parse("file:///ChangingRef.vue").unwrap();
        let original = source("\r\n", 0, unwrapping);
        state
            .documents
            .open(uri.clone(), original.clone(), 7, "vue".into());
        state.update_virtual_docs(&uri, &original);
        let old = IdeContext::new(&state, &uri, cursor(&original, unwrapping)).unwrap();
        let captured = stamp(&state, &uri);
        assert_eq!(
            serde_json::to_value(collect(&old, Some(captured), unwrapping)).unwrap(),
            expected(&uri, 3, 36, Some(7), unwrapping)
        );
        let changed = source("\r\n", 1, unwrapping);
        assert_ne!(original, changed);
        assert!(state.documents.apply_changes(
            &uri,
            vec![TextDocumentContentChangeEvent {
                range: None,
                range_length: None,
                text: changed.clone()
            }],
            8
        ));
        state.update_virtual_docs(&uri, &changed);
        assert!(collect(&old, Some(captured), unwrapping).is_empty());
        let current = IdeContext::new(&state, &uri, cursor(&changed, unwrapping)).unwrap();
        let changed_stamp = stamp(&state, &uri);
        assert_eq!(
            serde_json::to_value(collect(&current, Some(changed_stamp), unwrapping)).unwrap(),
            expected(&uri, 4, 36, Some(8), unwrapping)
        );
        state.documents.close(&uri);
        assert!(collect(&current, Some(changed_stamp), unwrapping).is_empty());
        let reopened = source("\r\n", 2, unwrapping);
        assert_ne!(changed, reopened);
        state
            .documents
            .open(uri.clone(), reopened.clone(), 1, "vue".into());
        state.update_virtual_docs(&uri, &reopened);
        assert!(collect(&old, Some(captured), unwrapping).is_empty());
        assert!(collect(&current, Some(changed_stamp), unwrapping).is_empty());
        let fresh = IdeContext::new(&state, &uri, cursor(&reopened, unwrapping)).unwrap();
        assert_eq!(
            serde_json::to_value(collect(&fresh, Some(stamp(&state, &uri)), unwrapping)).unwrap(),
            expected(&uri, 5, 36, Some(1), unwrapping)
        );
        assert_eq!(state.documents.text(&uri).unwrap(), reopened);
    }
}

#[test]
fn ref_value_fixes_refuse_copied_sources_foreign_documents_and_forged_versions() {
    for unwrapping in [false, true] {
        let state = ServerState::new();
        let uri = Url::parse("file:///OwnedRef.vue").unwrap();
        let foreign = Url::parse("file:///ForeignRef.vue").unwrap();
        let text = source("\n", 0, unwrapping);
        for name in [&uri, &foreign] {
            state
                .documents
                .open(name.clone(), text.clone(), 7, "vue".into());
            state.update_virtual_docs(name, &text);
        }
        let offset = cursor(&text, unwrapping);
        let ctx = IdeContext::new(&state, &uri, offset).unwrap();
        let captured = stamp(&state, &uri);
        let copied = IdeContext::with_content(&state, &uri, offset, Arc::new(text.clone()));
        assert!(!Arc::ptr_eq(&ctx.content, &copied.content));
        let other = IdeContext::new(&state, &foreign, offset).unwrap();
        // Positive legacy twins keep selector failures from impersonating an
        // authority refusal. The real current source must remain publishable.
        for refused in [&copied, &other] {
            assert_eq!(collect(refused, None, unwrapping).len(), 1);
            assert!(collect(refused, Some(captured), unwrapping).is_empty());
        }
        assert!(
            collect(
                &ctx,
                Some(LintEditStamp {
                    version: 8,
                    ..captured
                }),
                unwrapping
            )
            .is_empty()
        );
        assert_eq!(
            serde_json::to_value(collect(&ctx, Some(captured), unwrapping)).unwrap(),
            expected(&uri, 3, 36, Some(7), unwrapping)
        );
        assert_eq!(state.documents.text(&uri).unwrap(), text);
    }
}

#[test]
fn invalid_ref_value_byte_spans_refuse_without_partial_actions() {
    let state = ServerState::new();
    let uri = Url::parse("file:///RefSpan.vue").unwrap();
    let text = source("\n", 0, false);
    state
        .documents
        .open(uri.clone(), text.clone(), 7, "vue".into());
    let ctx = IdeContext::new(&state, &uri, cursor(&text, false)).unwrap();
    let inside = text.find('🌸').unwrap() + 1;
    for span in [
        std::ops::Range { start: 3, end: 2 },
        inside..inside + 1,
        text.len() + 1..text.len() + 1,
        usize::MAX..usize::MAX,
    ] {
        assert!(
            quick_fix(
                &ctx,
                "invalid".into(),
                span,
                "x",
                Some(true),
                Some(stamp(&state, &uri))
            )
            .is_none()
        );
    }
    assert_eq!(state.documents.text(&uri).unwrap(), text);
}
