//! Configured Nuxt declarations retain their original global authority.
use crate::check_canon_recent_issues_cli::{
    link_workspace_vue, resolve_test_corsa_path, workspace_root,
};
use crate::support::corsa_requirement;
use serde_json::{Value, json};
use std::{path::Path, process::Command};

const INPUTS: &[(&str, &str)] = &[
    ("package.json", "package.json.txt"),
    ("nuxt.config.ts", "nuxt.config.ts.txt"),
    ("tsconfig.json", "tsconfig.json.txt"),
    ("App.vue", "App.vue.txt"),
    ("i18n.ts", "i18n.ts.txt"),
    ("composables/translate.ts", "composables/translate.ts.txt"),
    (".nuxt/nuxt.d.ts", "generated/nuxt.d.ts.txt"),
    (".nuxt/imports.d.ts", "generated/imports.d.ts.txt"),
    (
        ".nuxt/types/imports.d.ts",
        "generated/types/imports.d.ts.txt",
    ),
    (".nuxt/types/i18n.d.ts", "generated/types/i18n.d.ts.txt"),
];

fn check(
    project: &Path,
    checker: &Path,
    name: &str,
    inputs: &[&str],
    diagnostics: &[&str],
) -> Value {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(project)
        .arg("check")
        .args(inputs)
        .args(["--format", "json", "--corsa-path"])
        .arg(checker)
        .output()
        .unwrap();
    let capture = workspace_root().join("target/differential/nuxt-augmentation-precedence-14791");
    std::fs::create_dir_all(&capture).unwrap();
    std::fs::write(capture.join(format!("{name}.stdout")), &output.stdout).unwrap();
    std::fs::write(capture.join(format!("{name}.stderr")), &output.stderr).unwrap();
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        output.status.code(),
        Some(i32::from(!diagnostics.is_empty())),
        "{report}"
    );
    assert_eq!(report["warningCount"], 0, "{report}");
    assert_eq!(report["errorCount"], diagnostics.len(), "{report}");
    let mut expected_files = vec![json!({"file": "App.vue", "diagnostics": diagnostics})];
    if inputs.is_empty() && name != "referenced-control" {
        expected_files.insert(
            0,
            json!({"file": ".nuxt/types/i18n.d.ts", "diagnostics": []}),
        );
    }
    assert_eq!(report["files"], json!(expected_files));
    report
}

fn prepare_project() -> tempfile::TempDir {
    let project = tempfile::tempdir().unwrap();
    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker/nuxt-augmentation-precedence-14791");
    for &(name, input) in INPUTS {
        let target = project.path().join(name);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(fixture.join(input), target).unwrap();
    }
    link_workspace_vue(project.path()).unwrap();
    project
}

#[test]
fn nuxt_manifest_augmentation_keeps_explicit_root_precedence() {
    let Some(checker) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = prepare_project();
    let app = project.path().join("App.vue");
    let original = std::fs::read_to_string(&app).unwrap();
    let clean = check(project.path(), &checker, "original", &[], &[]);
    std::fs::write(
        &app,
        original.replace("</script>", "translation.missing;\n</script>"),
    )
    .unwrap();
    check(
        project.path(),
        &checker,
        "missing-payload",
        &[],
        &["error:3:13 [TS2339] Property 'missing' does not exist on type '{ text: string; }'."],
    );
    std::fs::write(&app, &original).unwrap();
    assert_eq!(check(project.path(), &checker, "repaired", &[], &[]), clean);

    let config_path = project.path().join("tsconfig.json");
    let mut config: Value = serde_json::from_slice(&std::fs::read(&config_path).unwrap()).unwrap();
    config["files"] = json!([
        ".nuxt/types/i18n.d.ts",
        ".nuxt/types/imports.d.ts",
        "App.vue"
    ]);
    std::fs::write(&config_path, serde_json::to_vec(&config).unwrap()).unwrap();
    let reversed = "<script setup lang=\"ts\">\nconst translated = useTranslation(\"en\")(\"status\");\n</script>\n<template><div>{{ translated }}</div></template>\n";
    std::fs::write(&app, reversed).unwrap();
    check(project.path(), &checker, "reversed", &[], &[]);
    std::fs::write(
        &app,
        reversed.replace(
            "</script>",
            "const invalid: number = translated;\n</script>",
        ),
    )
    .unwrap();
    check(
        project.path(),
        &checker,
        "reversed-negative",
        &[],
        &["error:3:7 [TS2322] Type 'string' is not assignable to type 'number'."],
    );
    std::fs::write(&app, &original).unwrap();
    config.as_object_mut().unwrap().remove("files");
    config["include"] = json!(["App.vue", ".nuxt/nuxt.d.ts"]);
    std::fs::write(&config_path, serde_json::to_vec(&config).unwrap()).unwrap();
    check(project.path(), &checker, "referenced-control", &[], &[]);
}

#[test]
fn scoped_check_preserves_nuxt_reference_and_include_precedence() {
    let Some(checker) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = prepare_project();
    let app = project.path().join("App.vue");
    let source = std::fs::read_to_string(&app).unwrap();
    let mut config: Value =
        serde_json::from_slice(&std::fs::read(project.path().join("tsconfig.json")).unwrap())
            .unwrap();
    config.as_object_mut().unwrap().remove("files");
    let config_path = project.path().join(".nuxt/tsconfig.app.json");
    let inputs = ["App.vue", "--tsconfig", ".nuxt/tsconfig.app.json"];

    config["include"] = json!(["../App.vue", "./nuxt.d.ts", "./types/i18n.d.ts"]);
    std::fs::write(&config_path, serde_json::to_vec(&config).unwrap()).unwrap();
    let clean = check(project.path(), &checker, "scoped-app", &inputs, &[]);

    std::fs::write(
        &app,
        source.replace("</script>", "translation.missing;\n</script>"),
    )
    .unwrap();
    check(
        project.path(),
        &checker,
        "scoped-missing-payload",
        &inputs,
        &["error:3:13 [TS2339] Property 'missing' does not exist on type '{ text: string; }'."],
    );
    std::fs::write(&app, source).unwrap();
    assert_eq!(
        check(project.path(), &checker, "scoped-repaired", &inputs, &[]),
        clean
    );

    config["include"] = json!(["../App.vue", "./types/i18n.d.ts", "./nuxt.d.ts"]);
    std::fs::write(config_path, serde_json::to_vec(&config).unwrap()).unwrap();
    check(
        project.path(),
        &checker,
        "scoped-reversed",
        &inputs,
        &[
            "error:2:9 [TS2339] Property 'enabled' does not exist on type '(text: string) => string'.",
            "error:2:18 [TS2339] Property 'translation' does not exist on type '(text: string) => string'.",
            "error:2:65 [TS2554] Expected 1 arguments, but got 2.",
        ],
    );
}

#[test]
fn scoped_nuxt_reference_order_does_not_restore_a_bare_vue_shim() {
    let Some(checker) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = prepare_project();
    let generated = project.path().join(".nuxt");
    let manifest = generated.join("nuxt.d.ts");
    let original_manifest = std::fs::read_to_string(&manifest).unwrap();
    std::fs::write(
        &manifest,
        vize_l0::cstr!("{original_manifest}/// <reference path=\"./types/wrapper.d.ts\" />\n"),
    )
    .unwrap();
    std::fs::write(
        generated.join("types/wrapper.d.ts"),
        "/// <reference path='vue-shim.d.ts' />\ndeclare const wrappedGlobal: string;\n",
    )
    .unwrap();
    std::fs::write(
        generated.join("types/vue-shim.d.ts"),
        "declare module 'vue' { export interface ComponentCustomProperties { legacy: boolean } }\n",
    )
    .unwrap();

    let config_path = generated.join("tsconfig.app.json");
    let mut config: Value =
        serde_json::from_slice(&std::fs::read(project.path().join("tsconfig.json")).unwrap())
            .unwrap();
    config.as_object_mut().unwrap().remove("files");
    config["include"] = json!(["../App.vue", "./nuxt.d.ts", "./types/i18n.d.ts"]);
    std::fs::write(config_path, serde_json::to_vec(&config).unwrap()).unwrap();
    let app = project.path().join("App.vue");
    let original = std::fs::read_to_string(&app).unwrap();
    std::fs::write(
        &app,
        original.replace(
            "</script>",
            "import { ref } from 'vue';\nconst label: string = ref(wrappedGlobal).value;\n</script>",
        ).replace("{{ translation.text }}", "{{ translation.text }} {{ label }}"),
    )
    .unwrap();
    check(
        project.path(),
        &checker,
        "scoped-reference-shim",
        &["App.vue", "--tsconfig", ".nuxt/tsconfig.app.json"],
        &[],
    );
}
