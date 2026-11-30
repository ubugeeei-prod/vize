use super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_carton::{String, append, cstr};

#[test]
fn isolated_dom_targets_report_initial_and_reused_value_errors() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let mut source = String::from(
        "<script setup lang=\"ts\">\nconst ready = true; void ready;\n</script>\n<template>\n",
    );
    let bad = [0, 1, 1025, 2047];
    let mut locations = Vec::new();
    for index in 0..2048 {
        let value = if bad.contains(&index) { "null" } else { "1" };
        if bad.contains(&index) {
            locations.push(index + 5);
        }
        append!(source, "<video :width.prop=\"{value}\" />\n");
    }
    source.push_str("</template>\n");
    let root = create_project_case(
        "reused-isolated-dom-value-target",
        &[
            (
                "tsconfig.json",
                r#"{"compilerOptions":{"strict":true,"noEmit":true,"skipLibCheck":true,"noUnusedLocals":true,"noUnusedParameters":true,"target":"ES2022","module":"ESNext","moduleResolution":"Bundler","lib":["ES2022","DOM","DOM.Iterable"]},"vueCompilerOptions":{"strictTemplates":true},"include":["src/**/*.vue"]}"#,
            ),
            ("src/App.vue", &source),
        ],
    );
    let actual = snapshot_project_diagnostics(&root).unwrap();
    std::fs::remove_dir_all(root).unwrap();
    let mut expected: Vec<(String, Option<u32>, String)> = locations
        .iter()
        .map(|line| {
            (
                "src/App.vue".into(),
                Some(2322),
                cstr!("{line}:9:error Type 'null' is not assignable to type 'number'."),
            )
        })
        .collect();
    expected.sort();
    assert_eq!(actual, expected);
}
