//! Augmented native listeners retain typed payloads and native fallbacks.
use super::{link_workspace_vue, resolve_test_corsa_path, workspace_root};
use crate::support::corsa_requirement;
use serde_json::{Value, json};
use std::{fs, path::Path, process::Command};

fn check(project: &Path, checker: &Path, name: &str, diagnostics: &[&str]) -> Value {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(project)
        .args(["check", "--format", "json", "--corsa-path"])
        .arg(checker)
        .env("VIZE_CANON_CACHE_ROOT", project.join("cache"))
        .output()
        .unwrap();
    let capture = workspace_root().join("target/differential/augmented-native-listener");
    fs::create_dir_all(&capture).unwrap();
    fs::write(capture.join(format!("{name}.stdout")), &output.stdout).unwrap();
    fs::write(capture.join(format!("{name}.stderr")), &output.stderr).unwrap();
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        output.status.code(),
        Some(i32::from(!diagnostics.is_empty())),
        "{name}: {report}"
    );
    assert_eq!(
        report,
        json!({
            "files": [
                { "file": "App.vue", "diagnostics": diagnostics },
                { "file": "global.d.ts", "diagnostics": [] }
            ],
            "programs": [{
                "root": ".", "tsconfig": "tsconfig.json",
                "compilerOptions": {
                    "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true,
                    "skipLibCheck": true, "strict": true, "target": "ESNext", "types": []
                },
                "files": ["App.vue", "global.d.ts"]
            }],
            "errorCount": diagnostics.len(), "warningCount": 0, "fileCount": 2
        })
    );
    report
}

#[test]
fn augmented_native_listener_payloads_preserve_typed_and_unregistered_controls() {
    let Some(checker) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker/augmented-native-listener-14793");
    for name in ["App.vue", "global.d.ts", "package.json", "tsconfig.json"] {
        fs::copy(
            fixture.join(format!("{name}.txt")),
            project.path().join(name),
        )
        .unwrap();
    }
    link_workspace_vue(project.path()).unwrap();
    let app = project.path().join("App.vue");
    let global = project.path().join("global.d.ts");
    let original_app = fs::read_to_string(&app).unwrap();
    let original_global = fs::read(&global).unwrap();
    let clean = check(project.path(), &checker, "original", &[]);
    fs::write(
        &app,
        original_app.replace("CustomEvent<boolean>", "CustomEvent<number>"),
    )
    .unwrap();
    check(project.path(), &checker, "wrong-detail", &[WRONG_DETAIL]);
    fs::write(&app, &original_app).unwrap();
    assert_eq!(check(project.path(), &checker, "repaired", &[]), clean);
    let unicode_app = original_app.replace("panel-change", "évent");
    let unicode_global = String::from_utf8(original_global.clone())
        .unwrap()
        .replace("onPanelChange", "onÉvent");
    fs::write(&app, &unicode_app).unwrap();
    fs::write(&global, &unicode_global).unwrap();
    let unicode_clean = check(project.path(), &checker, "unicode-positive", &[]);
    fs::write(
        &app,
        unicode_app.replace("CustomEvent<boolean>", "CustomEvent<number>"),
    )
    .unwrap();
    check(
        project.path(),
        &checker,
        "unicode-wrong-detail",
        &[UNICODE_WRONG_DETAIL],
    );
    fs::write(&app, &unicode_app).unwrap();
    assert_eq!(
        check(project.path(), &checker, "unicode-repaired", &[]),
        unicode_clean
    );
    fs::write(&global, "import 'vue'\n").unwrap();
    check(
        project.path(),
        &checker,
        "unicode-unregistered",
        &[UNICODE_UNREGISTERED],
    );
    fs::write(&app, &original_app).unwrap();
    fs::write(&global, &original_global).unwrap();
    fs::write(&global, "import 'vue'\n").unwrap();
    check(project.path(), &checker, "unregistered", &[UNREGISTERED]);
    fs::write(&global, &original_global).unwrap();
    let pointer = "<script setup lang=\"ts\">\nfunction clicked(event: PointerEvent) { console.log(event.type) }\n</script>\n<template><button @click=\"clicked\" /></template>\n";
    fs::write(&app, pointer).unwrap();
    check(project.path(), &checker, "native-pointer-positive", &[]);
    fs::write(&app, pointer.replace("PointerEvent", "KeyboardEvent")).unwrap();
    check(
        project.path(),
        &checker,
        "native-pointer-negative",
        &[POINTER_NEGATIVE],
    );
    provider_controls(project.path(), &checker, &original_app, &original_global);
    fs::write(&app, &original_app).unwrap();
    fs::write(&global, &original_global).unwrap();
    assert_eq!(check(project.path(), &checker, "final-repair", &[]), clean);
}

fn provider_controls(project: &Path, checker: &Path, original_app: &str, original_global: &[u8]) {
    let app = project.join("App.vue");
    let global = project.join("global.d.ts");
    fs::write(&app, original_app).unwrap();
    fs::write(
        &global,
        "declare module 'vue' { export interface GlobalComponents {} }\n",
    )
    .unwrap();
    check(project, checker, "missing-native-elements", &[UNREGISTERED]);
    fs::write(
        &app,
        original_app
            .replace("CustomEvent<boolean>", "Event")
            .replace("event.detail", "event.type"),
    )
    .unwrap();
    check(
        project,
        checker,
        "missing-native-elements-event-handler",
        &[],
    );

    let declaration = String::from_utf8(original_global.to_vec()).unwrap();
    fs::write(
        &global,
        declaration.replace("(event: CustomEvent<boolean>) => void", "any"),
    )
    .unwrap();
    fs::write(
        &app,
        original_app.replace("CustomEvent<boolean>", "CustomEvent<number>"),
    )
    .unwrap();
    check(project, checker, "declared-any-provider", &[]);

    fs::write(
        &global,
        declaration.replace(
            "(event: CustomEvent<boolean>) => void",
            "readonly ((event: CustomEvent<boolean>) => void)[]",
        ),
    )
    .unwrap();
    check(
        project,
        checker,
        "array-provider-wrong-detail",
        &[WRONG_DETAIL],
    );
    fs::write(&app, original_app).unwrap();
    check(project, checker, "array-provider-positive", &[]);
}

const WRONG_DETAIL: &str = "error:6:31 [TS2345] Argument of type '(event: CustomEvent<number>) => void' is not assignable to parameter of type '(_e: CustomEvent<boolean>) => unknown'.\nTypes of parameters 'event' and '_e' are incompatible.\nType 'CustomEvent<boolean>' is not assignable to type 'CustomEvent<number>'.\nType 'boolean' is not assignable to type 'number'. (source: <template><div @panel-change=\"changed\" /></template>)";

const UNREGISTERED: &str = "error:6:31 [TS2345] Argument of type '(event: CustomEvent<boolean>) => void' is not assignable to parameter of type '(_e: Event) => unknown'.\nTypes of parameters 'event' and '_e' are incompatible.\nType 'Event' is missing the following properties from type 'CustomEvent<boolean>': detail, initCustomEvent (source: <template><div @panel-change=\"changed\" /></template>)";

const POINTER_NEGATIVE: &str = "error:4:27 [TS2345] Argument of type '(event: KeyboardEvent) => void' is not assignable to parameter of type '(_e: PointerEvent) => unknown'.\nTypes of parameters 'event' and '_e' are incompatible.\nType 'PointerEvent' is missing the following properties from type 'KeyboardEvent': charCode, code, isComposing, key, and 8 more. (source: <template><button @click=\"clicked\" /></template>)";

const UNICODE_WRONG_DETAIL: &str = "error:6:24 [TS2345] Argument of type '(event: CustomEvent<number>) => void' is not assignable to parameter of type '(_e: CustomEvent<boolean>) => unknown'.\nTypes of parameters 'event' and '_e' are incompatible.\nType 'CustomEvent<boolean>' is not assignable to type 'CustomEvent<number>'.\nType 'boolean' is not assignable to type 'number'. (source: <template><div @évent=\"changed\" /></template>)";

const UNICODE_UNREGISTERED: &str = "error:6:24 [TS2345] Argument of type '(event: CustomEvent<boolean>) => void' is not assignable to parameter of type '(_e: Event) => unknown'.\nTypes of parameters 'event' and '_e' are incompatible.\nType 'Event' is missing the following properties from type 'CustomEvent<boolean>': detail, initCustomEvent (source: <template><div @évent=\"changed\" /></template>)";
