//! A generated constructor in the SFC must not claim an external authored type.
use crate::support::lsp_vue_project::Fixture;
use serde_json::json;

#[test]
fn external_authored_noinfer_instance_hover_remains_authored() {
    let source = "<script setup lang=\"ts\">\nimport { make } from './authored'\nconst value = make()\nconsole.log(value)\n</script>\n<template><div /></template>\n";
    let external = "export interface $ComponentInstance { authored: 'keep' }\nexport declare function make(): NoInfer<$ComponentInstance>\n";
    let mut project = Fixture::new_with_vue_component_project(
        source,
        "Parent.vue",
        &[("authored.d.ts", external)],
    );
    project.open(source);
    let uri = project.uri.clone();
    let result =
        project.request_file_with("textDocument/hover", &uri, source, "value =", json!({}));
    project.shutdown();
    assert_eq!(
        result["contents"]["value"],
        "```typescript\nconst value: NoInfer<$ComponentInstance>\n```"
    );
    assert_eq!(
        result["range"],
        json!({ "start": { "line": 2, "character": 6 }, "end": { "line": 2, "character": 11 } })
    );
}

#[test]
fn a_direct_vue_constructor_keeps_its_public_instance_hover() {
    let source = "<script setup lang=\"ts\">\nimport Child from './Child.vue'\nconst instance = new Child()\nconsole.log(instance)\n</script>\n<template><Child title=\"t\" /></template>\n";
    let mut project = Fixture::new_with_vue_component_project(
        source,
        "Parent.vue",
        &[("Child.vue", super::CHILD)],
    );
    project.open(source);
    let uri = project.uri.clone();
    for needle in ["instance =", "instance)"] {
        let result =
            project.request_file_with("textDocument/hover", &uri, source, needle, json!({}));
        assert_eq!(
            result["contents"]["value"],
            "```typescript\nconst instance: $ComponentInstance\n```"
        );
    }
    project.shutdown();
}
