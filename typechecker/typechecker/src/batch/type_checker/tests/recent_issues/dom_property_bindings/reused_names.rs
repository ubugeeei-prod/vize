use super::{create_project_case, resolve_test_tsgo_binary, snapshot_project_diagnostics};
use vize_carton::{String, append, cstr};

#[test]
fn reused_dom_target_reports_every_first_middle_and_last_bad_key() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let mut source = String::from(
        "<script setup lang=\"ts\">\nconst ready = true; void ready;\n</script>\n<template>\n",
    );
    let checks = 2048;
    let bad = [
        (0, "badDOM0"),
        (checks / 2, "badDOM1"),
        (checks - 1, "badDOM2"),
    ];
    for index in 0..checks {
        let key = bad
            .iter()
            .find(|(at, _)| *at == index)
            .map_or("srcObject", |(_, key)| *key);
        append!(source, "<video :{key}.prop=\"null\" />\n");
    }
    source.push_str("</template>\n");
    assert!(source.len() > 65_536);
    let root = create_project_case(
        "reused-dom-name-target",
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
    let mut expected: Vec<(String, Option<u32>, String)> = bad.iter().map(|(_, key)| {
        let at = source.find(*key).unwrap();
        let prefix = source.get(..at).unwrap();
        let line = prefix.bytes().filter(|&byte| byte == b'\n').count()+1;
        let column = prefix.rsplit('\n').next().unwrap().len()+1;
        ("src/App.vue".into(), Some(2353), cstr!("{line}:{column}:error Object literal may only specify known properties, and '\"{key}\"' does not exist in type 'Partial<HTMLVideoElement>'."))
    }).collect::<Vec<_>>();
    expected.sort();
    assert_eq!(actual, expected);
}
