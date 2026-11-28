//! A template value the compiler rejects reaches the editor once: as the
//! linter's `parser/template` or `vue/valid-v-for` diagnostic, never again
//! from the type checker.
#![expect(
    clippy::disallowed_methods,
    reason = "tower-lsp diagnostic codes are std strings"
)]

use super::DiagnosticService;
use super::editor_typecheck_fixture::{
    resolve_test_tsgo_binary, write_corsa_config, write_vue_test_package,
};
use crate::server::ServerState;
use tower_lsp::lsp_types::{NumberOrString, Url};

/// The script type error proves the type checker ran on this document.
const SOURCE: &str = "<script setup lang=\"ts\">\nconst count = 1\nconst total: number = 'x'\n</script>\n<template><p>{{ count + }}</p><p>{{ count + 1 }}</p><p v-for=\"item of\" :key=\"1\">x</p></template>\n";

#[test]
fn an_unfinished_template_value_is_reported_once() {
    let Some(corsa_path) = resolve_test_tsgo_binary() else {
        return;
    };
    let project = tempfile::TempDir::new().expect("temp project");
    let root = project.path();
    std::fs::create_dir_all(root.join("src")).expect("src dir");
    write_vue_test_package(root);
    write_corsa_config(root, &corsa_path);
    std::fs::write(
        root.join("tsconfig.json"),
        r#"{"compilerOptions":{"strict":true,"module":"ESNext","moduleResolution":"bundler","noEmit":true},"include":["src/**/*"]}"#,
    )
    .expect("tsconfig");
    let path = root.join("src/App.vue");
    std::fs::write(&path, SOURCE).expect("sfc");
    let uri = Url::from_file_path(&path).expect("file uri");
    let state = ServerState::new();
    state.apply_lsp_initialization_options(Some(&serde_json::json!({
        "lint": true,
        "ecosystem": false,
        "typecheck": true
    })));
    state.set_workspace_root(root.to_path_buf());
    state
        .documents
        .open(uri.clone(), SOURCE.to_string(), 1, "vue".to_string());
    state.load_workspace_config(root);

    let diagnostics = crate::runtime::block_on(DiagnosticService::collect_async(&state, &uri));
    let reported = diagnostics
        .iter()
        .map(|diagnostic| {
            (
                diagnostic.source.as_deref(),
                diagnostic.code.clone(),
                // Lint messages carry their help text after the first line.
                diagnostic.message.lines().next().unwrap_or_default(),
                (
                    diagnostic.range.start.line,
                    diagnostic.range.start.character,
                    diagnostic.range.end.line,
                    diagnostic.range.end.character,
                ),
            )
        })
        .collect::<Vec<_>>();
    assert_eq!(
        reported,
        [
            (
                Some("vize/lint"),
                Some(NumberOrString::String("parser/template".to_string())),
                "Error parsing JavaScript expression.",
                (4, 16, 4, 23),
            ),
            (
                Some("vize/lint"),
                Some(NumberOrString::String("vue/valid-v-for".to_string())),
                "v-for has invalid syntax: expected 'item in items' or '(item, index) in items'",
                (4, 55, 4, 70),
            ),
            (
                Some("vize/types"),
                Some(NumberOrString::Number(2322)),
                "Type 'string' is not assignable to type 'number'.",
                (2, 6, 2, 11),
            ),
        ],
        "{diagnostics:#?}"
    );
}
