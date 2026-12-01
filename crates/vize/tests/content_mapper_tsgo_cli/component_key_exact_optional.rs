//! Under `exactOptionalPropertyTypes`, a component's `:key` that may be
//! `undefined` is rejected through the Content Mapper as it is by `vue-tsc`,
//! which reports `TS2379` at the same tag. Keys of type `string`, `number` or
//! `symbol`, a native element's key and a `<template v-for>` key stay silent.

use std::path::PathBuf;

use super::{
    CompactString, TSGO_ENV, check_project, cstr, install_mapper_manifest, install_vue_package,
    output_text, workspace_root,
};

macro_rules! pinned {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/component-key-exact-optional/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 3] = [
    ("tsconfig.json", pinned!("tsconfig.json.txt")),
    ("src/Card.vue", pinned!("Card.vue.txt")),
    ("src/List.vue", pinned!("List.vue.txt")),
];

const EXPECTED: [&str; 3] = [
    "src/List.vue(10,4) TS2322",
    "src/List.vue(11,4) TS2322",
    "src/List.vue(15,41) TS2339",
];

/// Each diagnostic's head line as `file(line,col) code`.
fn located(stdout: &str) -> Vec<CompactString> {
    stdout
        .lines()
        .filter_map(|line| line.split_once(": error "))
        .map(|(at, rest)| cstr!("{at} {}", rest.split(':').next().unwrap_or(rest)))
        .collect()
}

#[test]
fn standard_tsgo_rejects_an_undefined_component_key_under_exact_optional_property_types() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping component key exact optional: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let cases_root = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases_root).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-component-key-exact-optional-")
        .tempdir_in(&cases_root)
        .unwrap();
    let project = project.path();
    install_mapper_manifest(project);
    install_vue_package(project);
    for (path, contents) in FILES {
        let path = project.join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, contents).unwrap();
    }
    let output = check_project(&tsgo, project, "tsconfig.json");
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let located = located(std::str::from_utf8(&output.stdout).unwrap());
    assert_eq!(
        located.iter().map(|at| at.as_str()).collect::<Vec<_>>(),
        EXPECTED,
        "{}",
        output_text(&output)
    );
}
