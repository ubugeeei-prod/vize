//! #14791: configured Nuxt declarations retain their original global authority.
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

fn check(project: &Path, checker: &Path, name: &str, diagnostics: &[&str]) -> Value {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(project)
        .args(["check", "--format", "json", "--corsa-path"])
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
    if name != "referenced-control" {
        expected_files.insert(
            0,
            json!({"file": ".nuxt/types/i18n.d.ts", "diagnostics": []}),
        );
    }
    assert_eq!(report["files"], json!(expected_files));
    report
}

#[test]
fn nuxt_manifest_augmentation_keeps_explicit_root_precedence() {
    let Some(checker) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker/nuxt-augmentation-precedence-14791");
    for &(name, input) in INPUTS {
        let target = project.path().join(name);
        std::fs::create_dir_all(target.parent().unwrap()).unwrap();
        std::fs::copy(fixture.join(input), target).unwrap();
    }
    link_workspace_vue(project.path()).unwrap();
    let app = project.path().join("App.vue");
    let original = std::fs::read_to_string(&app).unwrap();
    let clean = check(project.path(), &checker, "original", &[]);
    std::fs::write(
        &app,
        original.replace("</script>", "translation.missing;\n</script>"),
    )
    .unwrap();
    check(
        project.path(),
        &checker,
        "missing-payload",
        &["error:3:13 [TS2339] Property 'missing' does not exist on type '{ text: string; }'."],
    );
    std::fs::write(&app, &original).unwrap();
    assert_eq!(check(project.path(), &checker, "repaired", &[]), clean);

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
    check(project.path(), &checker, "reversed", &[]);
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
        &["error:3:7 [TS2322] Type 'string' is not assignable to type 'number'."],
    );
    std::fs::write(&app, &original).unwrap();
    config.as_object_mut().unwrap().remove("files");
    config["include"] = json!(["App.vue", ".nuxt/nuxt.d.ts"]);
    std::fs::write(&config_path, serde_json::to_vec(&config).unwrap()).unwrap();
    check(project.path(), &checker, "referenced-control", &[]);
}
