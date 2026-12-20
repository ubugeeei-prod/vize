//! A dynamic component's literal wrapper does not name the value of :is.
use super::*;

#[test]
fn dynamic_is_rename_preserves_the_builtin_component_tags() {
    crate::runtime::block_on(async {
        let Some(tsgo_path) = resolve_tsgo_binary() else {
            return;
        };
        let project = tempfile::tempdir().expect("temp project");
        let root = project.path().canonicalize().expect("canonical root");
        fs::write(root.join("tsconfig.json"),r#"{"compilerOptions":{"strict":true,"target":"ESNext","module":"ESNext","moduleResolution":"bundler","noEmit":true},"include":["**/*"]}"#).expect("config");
        let source = r#"<script setup lang="ts">
const layoutComponent = () => null
</script>
<template>
  <component :is="layoutComponent" />
  <component v-bind:is="layoutComponent">雪</component>
</template>
"#;
        let file = root.join("App.vue");
        fs::write(&file, source).expect("source");
        let uri = Url::from_file_path(&file).expect("URI");
        let state = ServerState::new();
        state.set_workspace_root(root.clone());
        state
            .documents
            .open(uri.clone(), source.to_string(), 1, "vue".to_string());
        let bridge = Arc::new(CorsaBridge::with_config(CorsaBridgeConfig {
            corsa_path: Some(tsgo_path),
            working_dir: Some(root),
            timeout_ms: 30_000,
            ..Default::default()
        }));
        bridge.spawn().await.expect("checker");
        let mut transactions = Vec::new();
        for (start, _) in source.match_indices("layoutComponent") {
            let ctx = IdeContext::new(&state, &uri, start + 2).expect("context");
            transactions.push(
                RenameService::rename_with_corsa(&ctx, "nextLayout", Some(Arc::clone(&bridge)))
                    .await,
            );
        }
        bridge.shutdown().await.expect("shutdown");
        let expected = source
            .match_indices("layoutComponent")
            .map(|(start, name)| {
                let position = |offset| {
                    let (line, character) = crate::ide::offset_to_position(source, offset);
                    tower_lsp::lsp_types::Position::new(line, character)
                };
                TextEdit::new(
                    Range::new(position(start), position(start + name.len())),
                    "nextLayout".to_string(),
                )
            })
            .collect::<Vec<_>>();
        assert_eq!(expected.len(), 3);
        for answer in transactions {
            let answer = answer.expect("rename");
            assert_eq!(answer.document_changes, None);
            assert_eq!(
                answer.changes,
                Some(std::collections::HashMap::from([(
                    uri.clone(),
                    expected.clone()
                )]))
            );
        }
    });
}
