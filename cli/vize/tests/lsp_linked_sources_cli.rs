//! A file opened through a directory link and through its real path keeps its
//! diagnostics and hover.
#![cfg(all(test, unix))]
use crate::support::lsp_vue_project as project;

use project::Fixture;
use serde_json::{Value, json};

const APP: &str = "<script setup lang=\"ts\">\nimport Comp from './a/Comp.vue';\n</script>\n<template><Comp :count=\"1\" /></template>\n";
const COMP: &str = "<script setup lang=\"ts\">\nimport { value } from './value';\ndefineProps<{ count: number }>();\nconst wrong: string = value;\n</script>\n<template>{{ count }}{{ wrong }}</template>\n";
const CONFIG: &str = r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true},"include":["src"]}"#;

#[test]
fn both_spellings_of_a_linked_file_keep_diagnostics_and_hover() {
    let mut fixture = Fixture::new_with_vue_component_project(
        APP,
        "src/App.vue",
        &[
            ("package.json", r#"{"private":true}"#),
            ("tsconfig.json", CONFIG),
            ("shared/Comp.vue", COMP),
            ("shared/value.ts", "export const value = 1 as number;\n"),
        ],
    );
    std::os::unix::fs::symlink("../shared", fixture.project_root().join("src/a")).unwrap();
    assert_eq!(fixture.open(APP), json!([]));

    let [linked, physical] = ["src/a/Comp.vue", "shared/Comp.vue"].map(|file| {
        let uri = fixture.write_file(file, COMP);
        let diagnostics = fixture.open_file(&uri, COMP);
        let hover =
            fixture.request_file_with("textDocument/hover", &uri, COMP, "wrong:", json!({}));
        (rows(&diagnostics), hover["contents"]["value"].clone())
    });
    let expected = json!([[2322, { "line": 3, "character": 6 }]]);
    assert_eq!((&linked.0, &physical.0), (&expected, &expected));
    assert_eq!(linked.1, json!("```typescript\nconst wrong: string\n```"));
    assert_eq!(linked.1, physical.1);
    fixture.shutdown();
}

fn rows(diagnostics: &Value) -> Value {
    diagnostics
        .as_array()
        .unwrap()
        .iter()
        .map(|row| json!([row["code"], row["range"]["start"]]))
        .collect()
}
