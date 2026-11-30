//! #14176: accepting local completion candidates produces usable Vue source.
#![cfg(feature = "native")]
#![expect(
    clippy::disallowed_macros,
    clippy::disallowed_types,
    reason = "LSP test packets use standard String values"
)]

use super::{CompletionService, script};
use crate::{
    ide::{IdeContext, offset_to_position, position_to_offset},
    server::ServerState,
};
use tower_lsp::lsp_types::{CompletionItem, CompletionResponse, CompletionTextEdit, TextEdit, Url};

const REPORTED_APP: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-auto-imports-14176/App.vue.txt"
));
const REPORTED_COMPONENT: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-auto-imports-14176/HelloWorld.vue.txt"
));
const REPORTED_COMPLETIONS: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/lsp/completion-auto-imports-14176/response.expected.json"
));

#[track_caller]
fn array(response: Option<CompletionResponse>) -> Vec<CompletionItem> {
    match response.expect("completion response") {
        CompletionResponse::Array(items) => items,
        CompletionResponse::List(list) => list.items,
    }
}

fn apply(source: &str, item: &CompletionItem, primary: Option<TextEdit>) -> String {
    let mut edits = item.additional_text_edits.clone().unwrap_or_default();
    if let Some(CompletionTextEdit::Edit(edit)) = &item.text_edit {
        edits.push(edit.clone());
    } else if let Some(edit) = primary {
        edits.push(edit);
    }
    let mut edits = edits
        .into_iter()
        .map(|edit| {
            let start =
                position_to_offset(source, edit.range.start.line, edit.range.start.character)
                    .unwrap();
            let end =
                position_to_offset(source, edit.range.end.line, edit.range.end.character).unwrap();
            (start, end, edit.new_text)
        })
        .collect::<Vec<_>>();
    edits.sort_by_key(|(start, _, _)| std::cmp::Reverse(*start));
    let mut result = source.to_owned();
    for (start, end, text) in edits {
        result.replace_range(start..end, &text);
    }
    result
}

#[test]
fn vue_api_candidates_insert_an_import_and_keep_native_metadata() {
    for newline in ["\n", "\r\n"] {
        let source = REPORTED_APP
            .trim_end()
            .replace("const value", "// 🦊\nconst value")
            .replace("<template><Hel</template>", "<template><div /></template>")
            .replace('\n', newline);
        let state = ServerState::new();
        let uri = Url::parse("file:///completion/App.vue").unwrap();
        state
            .documents
            .open(uri.clone(), source.clone(), 1, "vue".into());
        let offset = source.find("compu").unwrap() + 5;
        let ctx = IdeContext::at_completion(&state, &uri, offset).unwrap();
        let items = array(CompletionService::complete(&ctx));
        let computed = items.iter().find(|item| item.label == "computed").unwrap();
        assert_eq!(computed.additional_text_edits.as_ref().unwrap().len(), 1);
        let (line, character) = offset_to_position(&source, offset - 5);
        let primary = TextEdit {
            range: tower_lsp::lsp_types::Range::new(
                tower_lsp::lsp_types::Position::new(line, character),
                tower_lsp::lsp_types::Position::new(line, character + 5),
            ),
            new_text: "computed".into(),
        };
        let applied = apply(&source, computed, Some(primary));
        assert_eq!(
            applied,
            format!(
                "<script setup lang=\"ts\">{newline}import {{ computed }} from 'vue';{newline}// 🦊{newline}const value = computed{newline}</script>{newline}<template><div /></template>"
            )
        );
        let native = CompletionItem {
            label: "computed".into(),
            sort_text: Some("native-rank".into()),
            data: Some(serde_json::json!({"native":"identity"})),
            ..Default::default()
        };
        let merged = script::merge_checker_completions(&ctx, true, vec![native.clone()]);
        let computed = merged.iter().find(|item| item.label == "computed").unwrap();
        assert_eq!(computed.sort_text, native.sort_text);
        assert_eq!(computed.data, native.data);
        assert!(computed.additional_text_edits.is_some());
        for name in [
            "defineProps",
            "defineEmits",
            "defineExpose",
            "defineSlots",
            "defineModel",
            "defineArt",
            "defineArtMeta",
        ] {
            let item = merged.iter().find(|item| item.label == name).unwrap();
            assert_eq!(item.additional_text_edits, None);
        }
    }
}

#[test]
fn existing_bindings_member_access_and_import_positions_get_no_extra_vue_import() {
    for (source, needle) in [
        (
            "<script setup>import { computed } from 'vue';\nconst value = compu</script>",
            "= compu",
        ),
        (
            "<script setup>const computed = 1;\nconst value = compu</script>",
            "= compu",
        ),
        (
            "<script setup>const value = object.compu</script>",
            ".compu",
        ),
        (
            "<script setup>\nimport { compu } from 'vue'\n</script>",
            "{ compu",
        ),
    ] {
        let state = ServerState::new();
        let uri = Url::parse("file:///completion/App.vue").unwrap();
        state
            .documents
            .open(uri.clone(), source.into(), 1, "vue".into());
        let ctx =
            IdeContext::at_completion(&state, &uri, source.find(needle).unwrap() + needle.len())
                .unwrap();
        let merged = script::merge_checker_completions(
            &ctx,
            true,
            vec![CompletionItem {
                label: "computed".into(),
                ..Default::default()
            }],
        );
        let computed = merged.iter().find(|item| item.label == "computed").unwrap();
        assert!(
            computed.additional_text_edits.is_none(),
            "{source}: {computed:?}"
        );
    }
}

#[test]
fn closed_local_components_are_suggested_imported_and_invalidated() {
    crate::runtime::block_on(async {
        let root = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(root.path().join("src/components")).unwrap();
        let component = root.path().join("src/components/HelloWorld.vue");
        std::fs::write(&component, REPORTED_COMPONENT).unwrap();
        let source = REPORTED_APP
            .trim_end()
            .replace("compu", "1")
            .replace("<template>", "<template>🦊 ");
        let uri = Url::from_file_path(root.path().join("src/App.vue")).unwrap();
        let state = ServerState::new();
        state.set_workspace_root(root.path().to_path_buf());
        state
            .documents
            .open(uri.clone(), REPORTED_APP.into(), 0, "vue".into());
        let reported_ctx =
            IdeContext::at_completion(&state, &uri, REPORTED_APP.find("<Hel").unwrap() + 4)
                .unwrap();
        let reported_items =
            array(CompletionService::complete_with_corsa(&reported_ctx, None).await);
        assert_eq!(
            serde_json::to_value(&reported_items).unwrap(),
            serde_json::from_str::<serde_json::Value>(REPORTED_COMPLETIONS).unwrap(),
        );
        state
            .documents
            .open(uri.clone(), source.clone(), 1, "vue".into());
        let offset = source.find("<Hel").unwrap() + 4;
        let ctx = IdeContext::at_completion(&state, &uri, offset).unwrap();
        let items = array(CompletionService::complete_with_corsa(&ctx, None).await);
        let item = items
            .iter()
            .find(|item| item.label == "HelloWorld")
            .expect("closed component candidate");
        let applied = apply(&source, item, None);
        assert_eq!(
            applied,
            "<script setup lang=\"ts\">\nimport HelloWorld from './components/HelloWorld.vue';\nconst value = 1\n</script>\n<template>🦊 <HelloWorld</template>"
        );
        state
            .documents
            .open(uri.clone(), applied.clone(), 2, "vue".into());
        let ctx = IdeContext::at_completion(&state, &uri, applied.find("<HelloWorld").unwrap() + 4)
            .unwrap();
        let imported = array(CompletionService::complete_with_corsa(&ctx, None).await);
        assert!(
            imported
                .iter()
                .filter(|item| item.label == "HelloWorld")
                .all(|item| item.additional_text_edits.is_none())
        );
        state
            .documents
            .open(uri.clone(), source.clone(), 3, "vue".into());
        let component_uri = Url::from_file_path(&component).unwrap();
        state.forget_workspace_vue_files(component_uri.as_str());
        std::fs::remove_file(&component).unwrap();
        let ctx = IdeContext::at_completion(&state, &uri, offset).unwrap();
        let deleted = array(CompletionService::complete_with_corsa(&ctx, None).await);
        assert!(deleted.iter().all(|item| item.label != "HelloWorld"));
    });
}
