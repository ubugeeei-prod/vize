//! Build the checker project used by the completion origin controls.
use super::super::CompletionService;
use crate::{ide::IdeContext, server::ServerState};
use std::fs;
use tower_lsp::lsp_types::Url;

#[derive(Clone, Copy)]
pub(super) enum MemberCompletionRoute {
    Script,
    Template,
    NonFileScript,
}

/// Run one checker-backed component member request and return the raw checker
/// labels beside the labels produced by the selected Maestro route.
pub(super) async fn component_member_completion_labels(
    corsa_path: std::path::PathBuf,
    child_source: &str,
    parent_source: &str,
    cursor_needle: &str,
    route: MemberCompletionRoute,
    legacy_vue2: bool,
    extra_sources: &[(&str, &str)],
) -> (Vec<String>, Vec<String>) {
    let dir = crate::test_support::tempdir().unwrap();
    let src = dir.path().join("src");
    fs::create_dir_all(&src).unwrap();
    fs::write(
        dir.path().join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "noEmit": true
  },
  "include": ["src/**/*"]
}"#,
    )
    .unwrap();
    fs::write(
        src.join("vue.d.ts"),
        r#"declare module "vue" {
  export type DefineComponent<P = any, _B = any, _D = any> = { new(): { $props: P } };
  export interface Ref<T = unknown> { value: T }
  export interface ShallowRef<T = unknown> extends Ref<T> {}
}
"#,
    )
    .unwrap();
    if matches!(route, MemberCompletionRoute::NonFileScript) {
        fs::write(
            src.join(vize_canon::virtual_ts::SHARED_PREAMBLE_FILE_NAME),
            vize_canon::virtual_ts::SHARED_PREAMBLE_DTS,
        )
        .unwrap();
    }
    fs::write(src.join("Child.vue"), child_source).unwrap();
    for (name, content) in extra_sources {
        fs::write(src.join(name), content).unwrap();
    }
    let parent_path = src.join("Parent.vue");
    fs::write(&parent_path, parent_source).unwrap();

    let file_uri = Url::from_file_path(&parent_path).unwrap();
    let uri = if matches!(route, MemberCompletionRoute::NonFileScript) {
        Url::parse(&vize_l0::cstr!("untitled://workspace{}", file_uri.path())).unwrap()
    } else {
        file_uri
    };
    let state = ServerState::new();
    state.set_workspace_root(dir.path().to_path_buf());
    state.set_legacy_vue2_for_test(legacy_vue2);
    assert_eq!(
        state.legacy_vue2_enabled(),
        legacy_vue2,
        "the checker-backed control must use its requested Vue dialect"
    );
    state
        .documents
        .open(uri.clone(), parent_source.to_string(), 1, "vue".to_string());
    state.update_virtual_docs(&uri, parent_source);

    let bridge = std::sync::Arc::new(vize_canon::CorsaBridge::with_config(
        vize_canon::CorsaBridgeConfig {
            corsa_path: Some(corsa_path),
            working_dir: Some(dir.path().to_path_buf()),
            timeout_ms: 30_000,
            ..Default::default()
        },
    ));
    bridge.spawn().await.unwrap();

    let offset = parent_source.rfind(cursor_needle).unwrap() + cursor_needle.len();
    let ctx = IdeContext::new(&state, &uri, offset).unwrap();
    let (request_uri, line, character) = if matches!(route, MemberCompletionRoute::NonFileScript) {
        assert!(
            crate::ide::corsa_support::open_canonical_virtual_document(&ctx, &bridge)
                .await
                .is_none(),
            "the control must exercise the non-canonical checker fallback"
        );
        let setup = matches!(
            ctx.block_type,
            Some(crate::virtual_code::BlockType::ScriptSetup)
        );
        let docs = ctx.virtual_docs.as_ref().unwrap();
        let doc = if setup {
            &docs.script_setup
        } else {
            &docs.script
        }
        .as_ref()
        .unwrap();
        let offset =
            crate::ide::hover::HoverService::sfc_to_virtual_ts_script_offset(&ctx, offset).unwrap();
        let (line, character) = crate::ide::offset_to_position(&doc.content, offset);
        let request_path = crate::ide::corsa_support::script_request_path(&uri, setup);
        let request_uri = bridge
            .open_or_update_virtual_document(&request_path, &doc.content)
            .await
            .unwrap();
        (request_uri, line, character)
    } else {
        let document = crate::ide::corsa_support::open_canonical_virtual_document(&ctx, &bridge)
            .await
            .unwrap();
        let (line, character) =
            crate::ide::corsa_support::canonical_source_offset_to_position(&document, ctx.offset)
                .unwrap();
        (document.request_uri, line, character)
    };
    let raw_labels =
        CompletionService::request_resolvable(&ctx, &bridge, &request_uri, line, character)
            .await
            .into_iter()
            .map(|item| item.label)
            .collect::<Vec<_>>();
    let labels = match route {
        MemberCompletionRoute::Script => CompletionService::request_canonical(&ctx, &bridge)
            .await
            .unwrap(),
        MemberCompletionRoute::Template => {
            super::super::service_corsa_template::complete(&ctx, &bridge).await
        }
        MemberCompletionRoute::NonFileScript => {
            match CompletionService::complete_with_corsa(&ctx, Some(bridge.clone()))
                .await
                .unwrap()
            {
                tower_lsp::lsp_types::CompletionResponse::Array(items) => items,
                tower_lsp::lsp_types::CompletionResponse::List(list) => list.items,
            }
        }
    }
    .into_iter()
    .map(|item| item.label)
    .collect::<Vec<_>>();
    let _ = bridge.shutdown().await;

    (raw_labels, labels)
}
