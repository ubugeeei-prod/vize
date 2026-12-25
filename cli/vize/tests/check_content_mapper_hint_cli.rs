//! `vize check` points a project on TypeScript 7.1 or newer to the Content Mapper.
#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_methods, reason = "fixtures use std strings")]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]

use std::{fs, path::Path, process::Command};

use crate::support::{corsa_path, corsa_requirement};

const TSCONFIG: &str = r#"{
  "compilerOptions": { "module": "ESNext", "moduleResolution": "bundler", "strict": true, "noEmit": true },
  "include": ["src"]
}"#;
const VUE: &str = "<script setup lang=\"ts\">\nconst count: number = 1;\n</script>\n\n<template>{{ count }}</template>\n";

fn workspace_root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .expect("workspace root should exist")
}

fn runtime() -> Option<String> {
    corsa_requirement::required_or_skip(corsa_path::resolve(workspace_root()))
}

fn write(root: &Path, path: &str, content: &str) {
    let file = root.join(path);
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, content).unwrap();
}

/// Check one component against the given TypeScript version; returns stderr.
fn stderr(runtime: &str, name: &str, version: &str, tsconfig: &str, args: &[&str]) -> String {
    let root = workspace_root()
        .join("target/vize-tests/tests")
        .join(format!("content-mapper-hint-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    write(&root, "tsconfig.json", tsconfig);
    write(&root, "src/App.vue", VUE);
    write(
        &root,
        "base.json",
        r#"{ "contentMappers": [{ "package": "vize", "extensions": [".vue"] }] }"#,
    );
    write(
        &root,
        "node_modules/typescript/package.json",
        &format!(r#"{{ "name": "typescript", "version": "{version}" }}"#),
    );
    write(
        &root,
        "node_modules/vue/package.json",
        r#"{ "name": "vue", "version": "3.5.35", "types": "index.d.ts" }"#,
    );
    write(&root, "node_modules/vue/index.d.ts", "export {};\n");
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&root)
        .env("CORSA_PATH", runtime)
        .env("NO_COLOR", "1")
        .env_remove("FORCE_COLOR")
        .args(["check", "--servers", "1"])
        .args(args)
        .output()
        .unwrap();
    let _ = fs::remove_dir_all(&root);
    String::from_utf8(output.stderr).unwrap()
}

/// Progress lines come first; the recommendation closes the run.
fn recommendation(stderr: &str) -> Option<&str> {
    stderr
        .split_once("\nRecommended: ")
        .map(|(_, recommendation)| recommendation)
}

#[test]
fn typescript_7_1_projects_are_pointed_to_the_content_mapper() {
    let Some(runtime) = runtime() else {
        return;
    };
    let stderr = stderr(&runtime, "new", "7.1.2", TSCONFIG, &[]);
    assert_eq!(
        recommendation(&stderr),
        Some(
            "TypeScript 7.1.2 can check .vue files itself with the Vize Content Mapper.\n  \
             Add \"contentMappers\" to tsconfig.json, then run:\n    \
             npx tsc --runExternalCode --noEmit -p tsconfig.json\n  \
             Setup: https://vizejs.dev/guide/content-mapper\n"
        ),
        "{stderr}"
    );
}

#[test]
fn the_recommendation_stays_away_where_it_does_not_apply() {
    let Some(runtime) = runtime() else {
        return;
    };
    let declared = TSCONFIG.replacen(
        '{',
        "{\n  \"contentMappers\": [{ \"package\": \"vize\" }],",
        1,
    );
    let inherited = TSCONFIG.replacen('{', "{\n  \"extends\": \"./base.json\",", 1);
    let cases: [(&str, &str, &str, &[&str]); 5] = [
        ("old", "5.9.3", TSCONFIG, &[]),
        ("declared", "7.1.2", &declared, &[]),
        ("inherited", "7.1.2", &inherited, &[]),
        ("quiet", "7.1.2", TSCONFIG, &["--quiet"]),
        ("json", "7.1.2", TSCONFIG, &["--format", "json"]),
    ];
    for (name, version, tsconfig, args) in cases {
        let stderr = stderr(&runtime, name, version, tsconfig, args);
        assert_eq!(recommendation(&stderr), None, "{name}: {stderr}");
    }
}
