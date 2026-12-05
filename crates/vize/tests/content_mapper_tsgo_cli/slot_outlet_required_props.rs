//! A slot payload's missing members belong to the authored outlet tag.

use std::path::PathBuf;

use super::{TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text};
use vize_l0::{String, cstr};

#[test]
fn standard_tsgo_reports_missing_required_slot_payload_members() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping slot payload conformance: {TSGO_ENV} is not set");
        return;
    };
    assert!(tsgo.is_file(), "{TSGO_ENV} is not a file");
    let project = tempfile::tempdir().expect("temporary slot project");
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    std::fs::create_dir(project.path().join("src")).unwrap();
    std::fs::write(
        project.path().join("tsconfig.json"),
        r#"{"compilerOptions":{"strict":true,"target":"ES2022","module":"ESNext","moduleResolution":"bundler","noEmit":true},"contentMappers":[{"package":"vize","extensions":[".vue"]}],"include":["src/**/*.vue"]}"#,
    )
    .unwrap();
    for (name, attributes) in [
        ("Missing", ":item=\"item\""),
        ("Spread", "v-bind=\"{ item }\""),
        ("Valid", ":item=\"item\" :index=\"0\""),
    ] {
        let source = cstr!(
            "<script setup lang=\"ts\">\ndefineSlots<{{ default(props: {{ item: number; index: number }}): unknown }}>()\nconst item = 1\n</script>\n<template><slot {attributes} /></template>\n"
        );
        std::fs::write(
            project.path().join(cstr!("src/{name}.vue").as_str()),
            source.as_bytes(),
        )
        .unwrap();
    }
    let output = check_project(&tsgo, project.path(), "tsconfig.json");
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
    let mut diagnostics: Vec<String> = std::str::from_utf8(&output.stdout)
        .unwrap()
        .lines()
        .filter_map(|line| line.split_once(": error "))
        .map(|(at, rest)| cstr!("{at} {}", rest.split(':').next().unwrap_or(rest)))
        .collect();
    diagnostics.sort();
    assert_eq!(
        diagnostics,
        [
            "src/Missing.vue(5,12) TS2345",
            "src/Spread.vue(5,12) TS2345",
        ],
        "{}",
        output_text(&output)
    );
    assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
}
