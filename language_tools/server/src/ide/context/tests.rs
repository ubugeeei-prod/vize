use super::IdeContext;
#[cfg(feature = "native")]
use super::PositionVirtualDocuments;
use crate::server::ServerState;
use crate::virtual_code::BlockType;
use std::sync::Arc;
use tower_lsp::lsp_types::{Position, TextDocumentContentChangeEvent, Url};

const CONTEXT_SFC: &str = "<script setup>\r\nconst count = 1\r\n</script>\r\n<template><div title=\"雪😀\"  class=\"a\">{{ count }}</div></template>";

#[test]
fn positioned_cache_capture_rejects_a_pending_source_before_production() {
    for (name, original) in [
        (
            "Pending.vue",
            "<script setup lang=\"ts\">\nconst shared = 'old'\n</script>\n<template><p>{{ shared }}</p></template>\n",
        ),
        (
            "Pending.art.vue",
            "<script setup lang=\"ts\">\nconst shared = 'old'\n</script>\n<art title=\"Scope\" component=\"./Child.vue\"><variant name=\"A\" default><p>{{ shared }}</p></variant></art>\n",
        ),
    ] {
        let state = ServerState::new();
        let uri = Url::parse(&vize_shared_lib::cstr!("file:///{name}")).unwrap();
        state
            .documents
            .open(uri.clone(), original.into(), 1, "vue".into());
        state.update_virtual_docs(&uri, original);
        let previous = state.get_virtual_docs(&uri).unwrap();
        let warm = IdeContext::at_position(&state, &uri, Position::new(0, 0)).unwrap();
        assert!(Arc::ptr_eq(warm.virtual_docs.as_ref().unwrap(), &previous));

        let edited = original.replace("'old'", "'new雪😀'");
        assert!(state.documents.apply_changes(
            &uri,
            vec![TextDocumentContentChangeEvent {
                range: None,
                range_length: None,
                text: edited.clone(),
            }],
            2
        ));
        state.documents.await_production(&uri);
        let current = IdeContext::at_position(&state, &uri, Position::new(0, 0)).unwrap();
        assert_eq!(current.content.as_str(), edited);
        assert!(!Arc::ptr_eq(
            current.virtual_docs.as_ref().unwrap(),
            &previous
        ));

        let independent = ServerState::new();
        independent
            .documents
            .open(uri.clone(), edited.clone(), 2, "vue".into());
        independent.update_virtual_docs(&uri, &edited);
        assert_eq!(
            vize_shared_lib::cstr!("{:#?}", current.virtual_docs.as_ref().unwrap()),
            vize_shared_lib::cstr!("{:#?}", independent.get_virtual_docs(&uri).unwrap())
        );
    }
}

#[cfg(feature = "native")]
#[test]
fn a_position_snapshot_does_not_lend_its_projection_to_a_reopened_owner() {
    let state = ServerState::new();
    let uri = Url::parse("file:///ReopenedPosition.vue").unwrap();
    state
        .documents
        .open(uri.clone(), CONTEXT_SFC.into(), 1, "vue".into());
    state.update_virtual_docs(&uri, CONTEXT_SFC);
    let previous = state.get_virtual_docs(&uri).unwrap();
    let (snapshot, captured) = state
        .documents
        .snapshot_at_with_revision(&uri, Position::new(0, 0))
        .unwrap();
    state.documents.close(&uri);
    state
        .documents
        .open(uri.clone(), CONTEXT_SFC.into(), 1, "vue".into());

    // An already-owned input keeps its own matching source and projection.
    // A new request must validate the newly opened owner independently.
    let old = IdeContext::assemble_with_virtual_docs(
        &state,
        &uri,
        snapshot.offset,
        snapshot.content,
        false,
        PositionVirtualDocuments::Captured(captured),
    );
    assert!(Arc::ptr_eq(old.virtual_docs.as_ref().unwrap(), &previous));
    let reopened = IdeContext::at_position(&state, &uri, Position::new(0, 0)).unwrap();
    assert!(reopened.virtual_docs.is_none());
    state.documents.await_production(&uri);
    let current = IdeContext::at_position(&state, &uri, Position::new(0, 0)).unwrap();
    assert!(!Arc::ptr_eq(
        current.virtual_docs.as_ref().unwrap(),
        &previous
    ));
}

#[test]
fn completion_request_consumes_its_snapshot_and_keeps_every_cursor_boundary() {
    let state = ServerState::new();
    for path in ["App.vue", "Example.art.vue", "plain.html"] {
        let uri = Url::parse(&["file:///workspace/", path].concat()).unwrap();
        for source in [
            CONTEXT_SFC,
            "<script></script><script setup>雪😀</script>",
            "<script lang=\"ts\"/><template>x</template><style>.a { col }</style>",
            "<template>\r\n<div>😀</div>\r\n</template>",
        ] {
            state
                .documents
                .open(uri.clone(), source.into(), 1, "vue".into());
            for offset in (0..=source.len()).filter(|&at| source.is_char_boundary(at)) {
                let original = IdeContext::at_completion(&state, &uri, offset).unwrap();
                let snapshot = state.documents.text_snapshot(&uri).unwrap();
                assert!(Arc::ptr_eq(&snapshot, &original.content));
                let consumed = IdeContext::completion_with_content(&state, &uri, offset, snapshot);
                assert!(
                    Arc::ptr_eq(&consumed.content, &original.content),
                    "consume the revision snapshot, do not copy it"
                );
                assert_eq!(consumed.content, original.content);
                assert_eq!(consumed.offset, original.offset);
                assert_eq!(consumed.block_type, original.block_type, "{path}: {offset}");
            }
        }
    }
    let uri = Url::parse("file:///workspace/Snapshot.vue").unwrap();
    let source = "<script setup>const label = 'old';</script>";
    state
        .documents
        .open(uri.clone(), source.into(), 1, "vue".into());
    let snapshot = state.documents.text_snapshot(&uri).unwrap();
    let offset = source.find("</script>").unwrap();
    state.documents.open(
        uri.clone(),
        "<template>new</template>".into(),
        2,
        "vue".into(),
    );
    let consumed = IdeContext::completion_with_content(&state, &uri, offset, snapshot);
    assert_eq!(
        consumed.content.as_str(),
        source,
        "offset and content share one revision"
    );
    assert_eq!(consumed.block_type, Some(BlockType::ScriptSetup));
}

#[test]
fn positioned_context_shares_one_utf16_exact_revision_across_an_edit() {
    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/Unicode.vue").unwrap();
    let source = "<template>\r\n😀雪\r\n</template>";
    state
        .documents
        .open(uri.clone(), source.into(), 1, "vue".into());

    let old = IdeContext::at_position(&state, &uri, Position::new(1, 2)).unwrap();
    let resident = state.documents.text_snapshot(&uri).unwrap();
    assert!(Arc::ptr_eq(&old.content, &resident));
    assert_eq!(old.offset, "<template>\r\n😀".len());
    assert!(IdeContext::at_position(&state, &uri, Position::new(1, 1)).is_none());

    assert!(state.documents.apply_changes(
        &uri,
        vec![TextDocumentContentChangeEvent {
            range: None,
            range_length: None,
            text: "<template>\r\n海\r\n</template>".into(),
        }],
        2,
    ));
    let current = IdeContext::at_position(&state, &uri, Position::new(1, 1)).unwrap();
    assert!(!Arc::ptr_eq(&old.content, &current.content));
    assert_eq!(old.content.as_str(), source);
    assert_eq!(current.content.as_str(), "<template>\r\n海\r\n</template>");
}

fn context_responses(ctx: &IdeContext<'_>) -> serde_json::Value {
    use crate::ide::{CodeActionService, TypeService, ecosystem, offset_to_position};
    use tower_lsp::lsp_types::{Position, Range};

    let gap = ctx.content.find("  class").unwrap_or(0);
    let (line, character) = offset_to_position(&ctx.content, gap);
    let position = Position::new(line, character);
    let completions = TypeService::get_completions(ctx);
    serde_json::json!({
        "type": TypeService::get_type_at(ctx).map(|info| info.display.to_string()),
        "completion": completions.iter().find(|item| item.label == "count")
            .and_then(|item| item.detail.as_ref()).map(|detail| detail.to_string()),
        "actions": CodeActionService::code_actions(ctx, Range::new(position, position)),
        "fixes": CodeActionService::get_all_fixes(ctx),
        "ecosystem": ecosystem::completions(ctx),
    })
}

fn context_at_count<'a>(state: &'a ServerState, uri: &'a Url, text: &str) -> IdeContext<'a> {
    let offset = text
        .rfind("count")
        .map_or(0, |start| start + "count".len() - 1);
    IdeContext::testing(state, uri, offset, text.into())
}

#[test]
fn resident_context_consumers_keep_typed_results_and_authored_edits_after_changes() {
    use vize_incremental::DescriptorStats;

    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/Counter.vue").unwrap();
    let original = context_at_count(&state, &uri, CONTEXT_SFC);
    let first = context_responses(&original);
    assert_eq!(first["type"], "number");
    assert_eq!(first["completion"], "number");
    assert_eq!(first["actions"].as_array().unwrap().len(), 2);
    assert_eq!(
        first["fixes"]["changes"][uri.as_str()]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        state.resident.take_stats(),
        DescriptorStats {
            lookups: 1,
            parses: 1
        }
    );
    let warm = context_at_count(&state, &uri, CONTEXT_SFC);
    assert_eq!(context_responses(&warm), first);
    assert_eq!(
        state.resident.take_stats(),
        DescriptorStats {
            lookups: 1,
            parses: 0
        }
    );

    let edited = CONTEXT_SFC
        .replace("= 1", "= 'hello'")
        .replace("<template>", "\r\n<template>");
    let updated = context_at_count(&state, &uri, &edited);
    let changed = context_responses(&updated);
    assert_eq!(changed["type"], "string");
    assert_eq!(changed["completion"], "string");
    assert_ne!(changed["fixes"], first["fixes"]);
    assert_eq!(
        state.resident.take_stats(),
        DescriptorStats {
            lookups: 1,
            parses: 1
        }
    );
    let clean = ServerState::new();
    assert_eq!(
        changed,
        context_responses(&context_at_count(&clean, &uri, &edited))
    );
    assert_eq!(
        context_responses(&original),
        first,
        "in-flight contexts retain their own revision"
    );
    assert_eq!(
        state.resident.take_stats(),
        DescriptorStats {
            lookups: 0,
            parses: 0
        }
    );
}

#[test]
fn resident_context_consumers_preserve_spaced_declarations_and_annotations() {
    use crate::ide::TypeService;

    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/Counter.vue").unwrap();
    for (declaration, expected) in [
        ("const   count = 1", "number"),
        ("let  count = true", "boolean"),
        ("var   count: string = 'hello'", "string"),
    ] {
        let source = CONTEXT_SFC.replace("const count = 1", declaration);
        let ctx = context_at_count(&state, &uri, &source);
        assert_eq!(TypeService::get_type_at(&ctx).unwrap().display, expected);
        assert_eq!(context_responses(&ctx)["completion"], expected);
    }
}

#[test]
fn resident_context_consumers_share_parse_rejection_and_recovery() {
    use vize_incremental::DescriptorStats;

    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/Counter.vue").unwrap();
    for parses in [1, 0] {
        let broken = context_at_count(&state, &uri, "<template>{{count}}");
        assert_eq!(
            context_responses(&broken),
            serde_json::json!({
                "type": null, "completion": null, "actions": [], "fixes": null, "ecosystem": [],
            })
        );
        assert_eq!(
            state.resident.take_stats(),
            DescriptorStats { lookups: 1, parses }
        );
    }
    let fixed = context_responses(&context_at_count(&state, &uri, CONTEXT_SFC));
    assert_eq!(fixed["type"], "number");
    assert_eq!(
        state.resident.take_stats(),
        DescriptorStats {
            lookups: 1,
            parses: 1
        }
    );
    state.close_document(&uri);
    let _closed = state.resident.take_stats();
    assert_eq!(
        context_responses(&context_at_count(&state, &uri, CONTEXT_SFC)),
        fixed
    );
    assert_eq!(
        state.resident.take_stats(),
        DescriptorStats {
            lookups: 1,
            parses: 1
        }
    );
}

#[test]
fn script_insertion_points_do_not_change_byte_or_neighbor_classification() {
    let state = ServerState::new();
    for uri in [
        "file:///workspace/App.vue",
        "file:///workspace/Example.art.vue",
    ] {
        let uri = Url::parse(uri).unwrap();
        for (opening, expected) in [
            ("<script lang=\"ts\">", BlockType::Script),
            ("<script setup lang=\"ts\">", BlockType::ScriptSetup),
        ] {
            for body in ["", "\r\n", "const label = '\u{96ea}\u{1f600}';"] {
                let source = [opening, body, "</script>"].concat();
                let end = opening.len() + body.len();
                let point = IdeContext::testing(&state, &uri, end, source.clone());
                let insertion = IdeContext::testing_completion(&state, &uri, end, source.clone());
                assert_eq!(point.block_type, None);
                assert_eq!(insertion.block_type, Some(expected));
                assert_eq!(insertion.offset, end);
                assert_eq!(insertion.content.as_str(), source);
                for offset in [opening.len() - 1, end + 1, source.len()] {
                    let point = IdeContext::testing(&state, &uri, offset, source.clone());
                    let insertion =
                        IdeContext::testing_completion(&state, &uri, offset, source.clone());
                    assert_eq!(point.block_type, None);
                    assert_eq!(insertion.block_type, None);
                }
                if !body.is_empty() {
                    let offset = opening.len();
                    let point = IdeContext::testing(&state, &uri, offset, source.clone());
                    let insertion =
                        IdeContext::testing_completion(&state, &uri, offset, source.clone());
                    assert_eq!(point.block_type, Some(expected));
                    assert_eq!(insertion.block_type, Some(expected));
                }
            }
        }
    }
}

#[test]
fn self_closing_scripts_have_no_body_insertion_point() {
    let state = ServerState::new();
    for uri in [
        "file:///workspace/App.vue",
        "file:///workspace/Example.art.vue",
    ] {
        let uri = Url::parse(uri).unwrap();
        for source in ["<script lang=\"ts\"/>", "<script setup lang=\"ts\"/>"] {
            let insertion =
                IdeContext::testing_completion(&state, &uri, source.len(), source.into());
            assert_eq!(insertion.block_type, None);
        }
    }
}

#[test]
fn template_completion_insertion_preserves_style_and_point_boundaries() {
    let state = ServerState::new();
    let uri = Url::parse("file:///workspace/App.vue").unwrap();
    for (source, end, expected) in [
        (
            "<template>x</template>",
            "<template>x".len(),
            BlockType::Template,
        ),
        ("<style>x</style>", "<style>x".len(), BlockType::Style(0)),
    ] {
        for (offset, expected) in [(end - 1, Some(expected)), (end, None), (end + 1, None)] {
            let point = IdeContext::testing(&state, &uri, offset, source.into());
            let insertion = IdeContext::testing_completion(&state, &uri, offset, source.into());
            assert_eq!(point.block_type, expected);
            let expected_insertion = if source == "<template>x</template>" && offset == end {
                Some(BlockType::Template)
            } else {
                expected
            };
            assert_eq!(insertion.block_type, expected_insertion);
        }
    }
}

#[test]
fn root_pattern_requests_share_subject_classification_and_completion_insertion_points() {
    let project = tempfile::tempdir().unwrap();
    std::fs::write(
        project.path().join("vite.config.mjs"),
        r#"export default { vue: {"experimentals":{"patternedTemplate":true}} };"#,
    )
    .unwrap();
    let enabled = ServerState::new();
    enabled.load_workspace_config(project.path());
    let disabled = ServerState::new();
    let uri = Url::from_file_path(project.path().join("App.vue")).unwrap();
    let source = "<template v-match=\"result\" lang=\"html\"><p v-when=\"_\"/></template>";
    let start = source.find("result").unwrap();
    let end = start + "result".len();
    for offset in 0..source.find('>').unwrap() {
        let expected = (start..=end)
            .contains(&offset)
            .then_some(BlockType::Template);
        assert_eq!(
            IdeContext::testing_completion(&enabled, &uri, offset, source.into()).block_type,
            expected,
            "offset {offset}"
        );
        assert_eq!(
            IdeContext::testing(&enabled, &uri, offset, source.into()).block_type,
            (start..end)
                .contains(&offset)
                .then_some(BlockType::Template)
        );
        assert_eq!(
            IdeContext::testing_completion(&disabled, &uri, offset, source.into()).block_type,
            None
        );
    }
    for source in [
        "<template src=\"./other.html\" v-match=\"result\"/>",
        "<template lang=\"pug\" v-match=\"result\">p</template>",
        "<template v-match:arg=\"result\"><p/></template>",
        "<template v-match.once=\"result\"><p/></template>",
    ] {
        let offset = source.find("result").unwrap();
        assert_eq!(
            IdeContext::testing_completion(&enabled, &uri, offset, source.into()).block_type,
            None,
            "{source}"
        );
    }
}
