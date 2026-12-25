//! A rejected tail has one diagnostic; authored callback errors keep theirs.

use std::path::PathBuf;

use serde_json::json;
use vize_shared_lib::{String, cstr};

use super::super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    workspace_root,
};

fn diagnostics(tsgo: &std::path::Path, template: &str) -> Vec<String> {
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-rejected-tail-")
        .tempdir_in(cases_root)
        .unwrap();
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    std::fs::create_dir(project.path().join("src")).unwrap();
    std::fs::write(
        project.path().join("src/Child.vue"),
        "<script setup lang=\"ts\">defineEmits<{ save: [] }>()</script><template><p /></template>",
    )
    .unwrap();
    std::fs::write(
        project.path().join("src/App.vue"),
        cstr!(
            "<script setup lang=\"ts\">\nimport Child from './Child.vue';\nlet count = 1; const ready = true; const load = () => true; const first = () => {{}};\n</script>\n<template>\n{template}\n</template>\n"
        )
        .as_str(),
    )
    .unwrap();
    std::fs::write(
        project.path().join("tsconfig.json"),
        serde_json::to_vec_pretty(&json!({
            "compilerOptions": {
                "strict": true, "noEmit": true, "skipLibCheck": true,
                "target": "ESNext", "module": "preserve", "types": []
            },
            "contentMappers": [{ "package": "vize", "extensions": [".vue"] }],
            "include": ["src"]
        }))
        .unwrap(),
    )
    .unwrap();
    let output = check_project(tsgo, project.path(), "tsconfig.json");
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let actual = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .filter(|line| !line.is_empty())
        .map(|line| String::from(line.replace('\\', "/")))
        .collect::<Vec<_>>();
    assert_eq!(
        output.status.code(),
        Some(if actual.is_empty() { 0 } else { 2 }),
        "{}",
        output_text(&output)
    );
    actual
}

#[test]
fn native_and_component_callback_tails_report_once() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    for (template, expected) in [
        ("<button @click=\"count++; /* increment */\" />", vec![]),
        ("<button @click=\"count++\" />", vec![]),
        ("<button @click=\"first(); count++\" />", vec![]),
        ("<button @click=\"first(); count--\" />", vec![]),
        ("<Child @save=\"first(); count++\" />", vec![]),
        (
            "<button @click=\" missing +\" />",
            vec![
                "src/App.vue(6,17): error vize100002: Error parsing JavaScript expression: Unexpected token",
                "src/App.vue(6,18): error TS2304: Cannot find name 'missing'.",
            ],
        ),
        (
            "<button @click=\"() => { count + }\" />",
            vec!["src/App.vue(6,33): error TS1109: Expression expected."],
        ),
        (
            "<button @click=\"() => count +\" />",
            vec![
                "src/App.vue(6,17): error vize100002: Error parsing JavaScript expression: Unexpected token",
            ],
        ),
        (
            "<Child @save=\"() => count +\" />",
            vec![
                "src/App.vue(6,15): error vize100002: Error parsing JavaScript expression: Unexpected token",
            ],
        ),
        (
            "<p v-if=\"ready\" /><p v-else-if=\"load(\" />",
            vec![
                "src/App.vue(6,33): error vize100002: Error parsing JavaScript expression: Expected `)` but found `EOF`",
            ],
        ),
        (
            "<p v-if=\"ready\" /><p v-else-if=\"count + ++\" />",
            vec![
                "src/App.vue(6,33): error vize100002: Error parsing JavaScript expression: Unexpected token",
            ],
        ),
    ] {
        assert_eq!(diagnostics(&tsgo, template), expected, "{template}");
    }
}
