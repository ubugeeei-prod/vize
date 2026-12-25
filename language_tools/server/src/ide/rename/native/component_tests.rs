//! Default component import aliases retain all parser-owned tag spellings.

use crate::{
    ide::{IdeContext, ReferencesService, RenameService, position_to_offset},
    server::ServerState,
};
use std::sync::Arc;
use tower_lsp::lsp_types::{PrepareRenameResponse, TextEdit, Url};
use vize_typechecker_session::CorsaBridge;

const SOURCE: &str = "<script setup lang=\"ts\">\nimport MyCard from './MyCard.vue';\n</script>\n<template>🚀 <MyCard>text</MyCard><my-card>x</my-card><MyCard /></template>";

fn opened(source: &str) -> (tempfile::TempDir, ServerState, Url) {
    let directory = crate::test_support::tempdir().unwrap();
    std::fs::write(directory.path().join("Parent.vue"), source).unwrap();
    std::fs::write(
        directory.path().join("MyCard.vue"),
        "<template><slot /></template>",
    )
    .unwrap();
    let uri = Url::from_file_path(directory.path().join("Parent.vue")).unwrap();
    let state = ServerState::new();
    state.set_workspace_root(directory.path().to_path_buf());
    state
        .documents
        .open(uri.clone(), source.into(), 1, "vue".into());
    state.update_virtual_docs(&uri, source);
    (directory, state, uri)
}

fn span(source: &str, edit: &TextEdit) -> (usize, usize) {
    (
        position_to_offset(source, edit.range.start.line, edit.range.start.character).unwrap(),
        position_to_offset(source, edit.range.end.line, edit.range.end.character).unwrap(),
    )
}

#[test]
fn component_import_rename_keeps_all_six_sites_and_both_tag_spellings() {
    crate::runtime::block_on(async {
        for source in [SOURCE.to_string(), SOURCE.replace('\n', "\r\n")] {
            let (_directory, state, uri) = opened(&source);
            let mut queries: Vec<_> = source
                .match_indices("MyCard")
                .map(|(offset, _)| offset)
                .collect();
            // The import path names a file, not this local binding.
            queries.retain(|&offset| !source.get(..offset).unwrap().ends_with("./"));
            queries.extend(source.match_indices("my-card").map(|(offset, _)| offset));
            assert_eq!(queries.len(), 6);
            for offset in queries {
                let ctx = IdeContext::new(&state, &uri, offset + 1).unwrap();
                for bridge in [None, Some(Arc::new(CorsaBridge::new()))] {
                    let prepared =
                        RenameService::prepare_rename_with_corsa(&ctx, bridge.clone()).await;
                    let Some(PrepareRenameResponse::Range(range)) = prepared else {
                        panic!("missing exact token at {offset}: {prepared:?}")
                    };
                    assert_eq!(
                        position_to_offset(&source, range.start.line, range.start.character),
                        Some(offset)
                    );
                    let references =
                        ReferencesService::references_with_corsa(&ctx, true, bridge.clone())
                            .await
                            .unwrap();
                    assert_eq!(
                        references.len(),
                        6,
                        "all tags and the import: {references:?}"
                    );
                    let uses =
                        ReferencesService::references_with_corsa(&ctx, false, bridge.clone())
                            .await
                            .unwrap();
                    assert_eq!(uses.len(), 5);
                    let result = RenameService::rename_with_corsa(&ctx, "NewName", bridge)
                        .await
                        .unwrap();
                    let changes = result.changes.as_ref().unwrap();
                    assert_eq!(changes.len(), 1);
                    let edits = changes.get(&uri).unwrap();
                    assert_eq!(edits.len(), 6, "{offset}: {edits:?}");
                    let mut pascal = 0;
                    let mut kebab = 0;
                    for edit in edits {
                        let (start, end) = span(&source, edit);
                        match source.get(start..end).unwrap() {
                            "MyCard" => {
                                assert_eq!(edit.new_text, "NewName");
                                pascal += 1;
                            }
                            "my-card" => {
                                assert_eq!(edit.new_text, "new-name");
                                kebab += 1;
                            }
                            other => panic!("unowned text {other:?}"),
                        }
                    }
                    assert_eq!((pascal, kebab), (4, 2));
                    assert!(result.document_changes.is_none());
                }
                assert!(!state.has_corsa_bridge());
            }
        }
    });
}

#[test]
fn component_tag_anchors_ignore_comments_and_strings() {
    let source = "<script setup lang=\"ts\">import MyCard from './MyCard.vue'; const cards = [];</script><template><MyCard title=\"</MyCard>\">{{ '</MyCard>' }}<!-- </MyCard> --></MyCard><my-card /></template>";
    let (_directory, state, uri) = opened(source);
    let ctx = IdeContext::new(&state, &uri, source.find("import MyCard").unwrap() + 8).unwrap();
    let result = RenameService::component_rename(&ctx, "NewName").unwrap();
    let edits = result.changes.as_ref().unwrap().get(&uri).unwrap();
    let mut actual: Vec<_> = edits
        .iter()
        .map(|edit| (span(source, edit), edit.new_text.as_str()))
        .collect();
    actual.sort_unstable();
    let expected = [
        (source.find("import MyCard").unwrap() + 7, 6, "NewName"),
        (source.find("<MyCard title").unwrap() + 1, 6, "NewName"),
        (source.find("</MyCard><my-card").unwrap() + 2, 6, "NewName"),
        (source.find("<my-card").unwrap() + 1, 7, "new-name"),
    ]
    .map(|(start, len, replacement)| ((start, start + len), replacement));
    assert_eq!(actual, expected, "only the four parser-owned names change");
}

#[test]
fn public_or_uncertain_components_keep_the_existing_native_route() {
    for source in [
        SOURCE.replace("import MyCard", "import { MyCard }"),
        SOURCE.replace("my-card", "My-card"),
        SOURCE.replace(
            "<MyCard />",
            "<template v-for=\"MyCard in []\"><MyCard /></template>",
        ),
        SOURCE.replace(
            "<MyCard />",
            "<MyCard v-slot=\"{ MyCard }\"><MyCard /></MyCard>",
        ),
        SOURCE.replace("<MyCard />", "<div v-pre><MyCard /></div>"),
        SOURCE.replace("<MyCard />", "<component :is=\"MyCard\" />"),
        SOURCE.replace("<MyCard />", "<div is=\"vue:MyCard\"></div>"),
        SOURCE.replace("<MyCard />", "<MyCard.Item></MyCard.Item>"),
        SOURCE.replace("</script>", "const MyCard = 1;</script>"),
        SOURCE.replace("</script>", "defineExpose({ MyCard });</script>"),
        SOURCE.replace("</script>", "export { MyCard };</script>"),
        SOURCE.replace("setup lang", "lang"),
        SOURCE.replace("./MyCard.vue", "./MyCard.ts"),
        SOURCE.replace("setup lang", "setup generic=\"T\" lang"),
        SOURCE.replace(
            "</template>",
            "</template><style>.x { color: v-bind(MyCard) }</style>",
        ),
    ] {
        let (_directory, state, uri) = opened(&source);
        let ctx = IdeContext::new(&state, &uri, source.find("<MyCard>").unwrap() + 2).unwrap();
        assert_eq!(
            RenameService::component_rename(&ctx, "NewName"),
            None,
            "{source}"
        );
        assert_eq!(RenameService::component_prepare(&ctx), None, "{source}");
    }
    let source = SOURCE.replace(
        "import MyCard",
        "import NewName from './Other.vue'; import MyCard",
    );
    let (_directory, state, uri) = opened(&source);
    let ctx = IdeContext::new(&state, &uri, source.find("<MyCard>").unwrap() + 2).unwrap();
    for name in ["NewName", "class", "new-name"] {
        assert_eq!(RenameService::component_rename(&ctx, name), None);
    }
}

#[test]
fn lowercase_setup_queries_do_not_build_or_touch_component_projection_facts() {
    let source = SOURCE.replace("</script>", "const message = 'hello';</script>");
    let (_directory, state, uri) = opened(&source);
    let cell = state.documents.isolate_structural_snapshot(&uri).unwrap();
    let ctx = IdeContext::new(&state, &uri, source.find("message =").unwrap() + 1).unwrap();
    assert!(!cell.retained());
    assert_eq!(RenameService::component_prepare(&ctx), None);
    assert_eq!(RenameService::component_rename(&ctx, "nextMessage"), None);
    assert_eq!(
        crate::ide::references::structural::component_references(&ctx, true),
        None
    );
    assert!(
        !cell.retained(),
        "an unrelated query must not create a projection"
    );
    assert_eq!(cell.hit_count(), 0);
    assert!(ReferencesService::references(&ctx, true).is_some());
    let retained = cell.retained();
    let hits = cell.hit_count();
    assert_eq!(RenameService::component_rename(&ctx, "nextMessage"), None);
    assert_eq!(cell.retained(), retained);
    assert_eq!(
        cell.hit_count(),
        hits,
        "the component route must not access the ordinary cache"
    );
}

#[test]
fn component_kebab_rename_uses_vue_word_boundaries_and_unicode_lowercase() {
    let (_directory, state, uri) = opened(SOURCE);
    let ctx = IdeContext::new(&state, &uri, SOURCE.find("import MyCard").unwrap() + 8).unwrap();
    for (new_name, kebab) in [
        ("XMLHttp2Card", "x-m-l-http2-card"),
        ("MyİCard", "myi\u{307}card"),
        ("ÉCard", "écard"),
        ("GreekΣ", "greekς"),
    ] {
        assert_eq!(
            crate::ide::references::structural::component_hyphenate(new_name),
            kebab
        );
        let result = RenameService::component_rename(&ctx, new_name);
        if new_name != "XMLHttp2Card" {
            assert_eq!(result, None, "non-reversible tag alias {new_name}");
            continue;
        }
        let result = result.unwrap();
        let changes = result.changes.as_ref().unwrap();
        let edits = changes.get(&uri).unwrap();
        assert_eq!(edits.len(), 6);
        for edit in edits {
            let (start, end) = span(SOURCE, edit);
            assert_eq!(
                edit.new_text,
                if SOURCE.get(start..end) == Some("my-card") {
                    kebab
                } else {
                    new_name
                }
            );
        }
    }
}

#[test]
fn component_query_overlay_does_not_change_the_content_owned_cache() {
    let (_directory, state, uri) = opened(SOURCE);
    let cell = state.documents.isolate_structural_snapshot(&uri).unwrap();
    let ctx = IdeContext::new(&state, &uri, SOURCE.find("import MyCard").unwrap() + 8).unwrap();
    let original = ReferencesService::references(&ctx, true).unwrap();
    assert!(
        original.len() < 6,
        "the base collector retains its original packet"
    );
    let component = crate::ide::references::structural::component_references(&ctx, true).unwrap();
    assert_eq!(component.len(), 6);
    let before = cell.hit_count();
    assert_eq!(ReferencesService::references(&ctx, true), Some(original));
    assert_eq!(cell.hit_count() - before, usize::from(cell.retained()));
}

#[test]
fn owned_component_rename_refuses_reserved_names_and_collisions_atomically() {
    crate::runtime::block_on(async {
        let source = SOURCE.replace("</script>", "const NewName = 1;</script>");
        let (_directory, state, uri) = opened(&source);
        let mut queries: Vec<_> = source
            .match_indices("MyCard")
            .map(|(offset, _)| offset)
            .filter(|&offset| !source.get(..offset).unwrap().ends_with("./"))
            .collect();
        queries.extend(source.match_indices("my-card").map(|(offset, _)| offset));
        assert_eq!(queries.len(), 6);
        for offset in queries {
            let ctx = IdeContext::new(&state, &uri, offset + 1).unwrap();
            assert!(RenameService::component_prepare(&ctx).is_some());
            for name in [
                "div",
                "Div",
                "svg",
                "Svg",
                "math",
                "slot",
                "Slot",
                "template",
                "Template",
                "component",
                "Component",
                "KeepAlive",
                "Transition",
                "Teleport",
                "NewName",
                "newName",
                "class",
                "new-name",
                "MyİCard",
                "ÉCard",
                "GreekΣ",
                "İ",
                "ΟΣ",
                "_Card",
                "$Card",
                "écard",
            ] {
                for bridge in [None, Some(Arc::new(CorsaBridge::new()))] {
                    assert_eq!(
                        RenameService::rename_with_corsa(&ctx, name, bridge).await,
                        None,
                        "the entire owned transaction must refuse {name} at {offset}"
                    );
                }
            }
        }
    });
}

#[test]
fn component_namespace_root_refuses_partial_opening_only_rename() {
    crate::runtime::block_on(async {
        let source = SOURCE.replace("<MyCard />", "<MyCard /><MyCard.Item>x</MyCard.Item>");
        let (_directory, state, uri) = opened(&source);
        let queries = source
            .match_indices("MyCard")
            .filter(|(offset, _)| !source.get(..*offset).unwrap().ends_with("./"))
            .map(|(offset, _)| offset)
            .chain(source.match_indices("my-card").map(|(offset, _)| offset));
        for offset in queries {
            let ctx = IdeContext::new(&state, &uri, offset + 1).unwrap();
            assert_eq!(
                RenameService::rename_with_corsa(&ctx, "NewName", None).await,
                None,
                "dotted root at {offset} must not keep the old closing spelling"
            );
        }
    });
}
