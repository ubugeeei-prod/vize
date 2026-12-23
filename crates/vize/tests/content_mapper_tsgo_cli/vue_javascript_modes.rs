//! `tsc` checks a JavaScript SFC by its own options through the mapper.

use std::path::{Path, PathBuf};

use vize_l0::{String, cstr};

use super::options_array_native_root_13113::install_published_sdk;
use super::{
    TSGO_ENV, assert_success, check_project, install_mapper_manifest, output_text, run_tsgo,
    workspace_root,
};
use crate::support::vue_javascript_modes::{MODES, expected, link_vue, write};

#[test]
fn every_mode_reports_what_vue_tsc_reports() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    let cases = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-vue-javascript-modes-")
        .tempdir_in(cases)
        .unwrap();
    install_mapper_manifest(project.path());
    link_vue(project.path(), &workspace_root());
    for mode in MODES {
        write(
            project.path(),
            mode,
            r#", "contentMappers": [{ "package": "vize", "extensions": [".vue"] }]"#,
        );
        let checked = check_project(&tsgo, project.path(), "tsconfig.json");
        let output = output_text(&checked);
        // `path(line,column): error TScode: message`; a continuation is indented.
        let mut rows = std::str::from_utf8(&checked.stdout)
            .unwrap()
            .lines()
            .filter(|line| !line.is_empty() && !line.starts_with(' '))
            .map(|line| {
                let (path, rest) = line.split_once('(').unwrap_or_else(|| panic!("{output}"));
                let (position, rest) = rest.split_once("): error ").unwrap();
                cstr!("{path}:{} {rest}", position.replace(',', ":"))
            })
            .collect::<Vec<String>>();
        rows.sort();
        assert_eq!(rows, expected(mode), "{}: {output}", mode.name);
    }
}

/// A declaration file names the generated types it repeats and loads the helper
/// types it uses, so it is valid even for a project that checks its libraries.
#[test]
fn declarations_of_components_pass_a_library_check() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact Content Mapper conformance: {TSGO_ENV} is not set");
        return;
    };
    for published in [false, true] {
        check_declarations(&tsgo, published);
    }
}

fn check_declarations(tsgo: &Path, published: bool) {
    let cases = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    let project = tempfile::Builder::new()
        .prefix("content-mapper-vue-javascript-declarations-")
        .tempdir_in(cases)
        .unwrap();
    install_mapper_manifest(project.path());
    if published {
        install_published_sdk(project.path());
    }
    link_vue(project.path(), &workspace_root());
    for directory in ["src", "consumer"] {
        std::fs::create_dir_all(project.path().join(directory)).unwrap();
    }
    for (name, text) in [
        (
            "src/Panel.vue",
            "<script>\nimport { defineComponent } from 'vue'\nexport default defineComponent({\n  props: { title: { type: String, required: true } },\n  emits: ['close'],\n  data: () => ({ open: true }),\n})\n</script>\n<template><p :title=\"title\">{{ open }}</p></template>\n",
        ),
        (
            "src/Button.vue",
            "<script setup>\nconst props = defineProps({ size: { type: Number, required: true } })\nconst reset = () => props.size\ndefineExpose({ reset })\n</script>\n<template><button>{{ size }}</button></template>\n",
        ),
        (
            "src/Plain.vue",
            "<script>\nexport default { props: { count: { type: Number, required: true } }, methods: { go() { return 1 } } }\n</script>\n<template><p>{{ count }}</p></template>\n",
        ),
        (
            "src/Typed.vue",
            "<script lang=\"ts\">\nexport default { props: { count: { type: Number, required: true } }, methods: { go(): number { return 1 } } }\n</script>\n<template><p>{{ count }}</p></template>\n",
        ),
        (
            "src/names.ts",
            "export type PanelInstance = 1\nexport type PanelComponent = 1\nexport type ButtonInstance = 1\nexport type $Ctor = 1\n",
        ),
        (
            "src/panel.ts",
            "export * from './Panel.vue'\nexport * from './names'\nexport { default as Panel } from './Panel.vue'\n",
        ),
        (
            "src/button.ts",
            "export * from './Button.vue'\nexport * from './names'\nexport { default as Button } from './Button.vue'\n",
        ),
        (
            "tsconfig.json",
            r#"{ "compilerOptions": { "allowJs": true, "checkJs": true, "strict": true, "target": "ES2022",
"module": "ESNext", "moduleResolution": "bundler", "types": [], "rootDir": "src", "outDir": "out",
"declaration": true, "emitDeclarationOnly": true }, "include": ["src/**/*"],
"contentMappers": [{ "package": "vize", "extensions": [".vue"] }] }"#,
        ),
        (
            "consumer/use.ts",
            "import { Button } from '../out/button'\nimport { Panel } from '../out/panel'\nimport Plain from '../out/Plain.vue'\nimport Typed from '../out/Typed.vue'\nconst size: number = new Button({ size: 1 }).reset()\nconst title: string = new Panel({ title: '' }).title\nconst counts: number[] = [new Plain({ count: 1 }).go(), new Typed({ count: 1 }).go()]\nexport { size, title, counts }\n",
        ),
        (
            "tsconfig.consumer.json",
            r#"{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext",
"moduleResolution": "bundler", "types": [], "allowArbitraryExtensions": true, "skipLibCheck": false,
"noEmit": true }, "files": ["consumer/use.ts"] }"#,
        ),
    ] {
        std::fs::write(project.path().join(name), text).unwrap();
    }
    for config in ["tsconfig.json", "tsconfig.consumer.json"] {
        assert_success(&run_tsgo(
            tsgo,
            project.path(),
            &["--runExternalCode", "-p", config, "--pretty", "false"],
        ));
    }
}
