//! A parameterless named slot must not discard computed generic payloads.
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
    let capture = workspace_root().join("target/differential/mixed-parameterless-slots");
    fs::create_dir_all(&capture).unwrap();
    fs::write(capture.join(format!("{name}.stdout")), &output.stdout).unwrap();
    fs::write(capture.join(format!("{name}.stderr")), &output.stderr).unwrap();
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    let mut expected:Value=serde_json::from_str(include_str!(concat!(env!("CARGO_MANIFEST_DIR"),"/../../tests/_fixtures/differential/typechecker/mixed-parameterless-slots-14795/expected-packet.json.txt"))).unwrap();
    expected["files"][0]["diagnostics"] = json!(diagnostics);
    expected["errorCount"] = json!(diagnostics.len());
    assert_eq!(
        output.status.code(),
        Some(i32::from(!diagnostics.is_empty())),
        "{report}"
    );
    assert_eq!(report, expected);
    report
}
#[test]
fn parameterless_slots_preserve_computed_payloads_without_opening_empty_or_union_names() {
    let Some(checker) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker/mixed-parameterless-slots-14795");
    for name in [
        "App.vue",
        "List.vue",
        "types.ts",
        "tsconfig.json",
        "package.json",
    ] {
        fs::copy(
            fixture.join(format!("{name}.txt")),
            project.path().join(name),
        )
        .unwrap();
    }
    link_workspace_vue(project.path()).unwrap();
    let app = project.path().join("App.vue");
    let types = project.path().join("types.ts");
    let original_app = fs::read_to_string(&app).unwrap();
    let original_types = fs::read_to_string(&types).unwrap();
    // #14815: the declaration's local import alias is not in List.vue's scope.
    let imported = original_types
        .replacen(
            "type Key",
            "import type { Ref as Box } from 'vue'\ntype Key",
            1,
        )
        .replace("{ item: T }", "Box<T>");
    let consumer = original_app
        .replace("{ item }", "{ value }")
        .replace("item.title", "value.title");
    fs::write(&types, imported).unwrap();
    fs::write(&app, &consumer).unwrap();
    check(project.path(), &checker, "imported-payload", &[]);
    fs::write(&app, consumer.replace("value.title", "value.missing")).unwrap();
    check(
        project.path(),
        &checker,
        "imported-negative",
        &[&MISSING.replace("item", "value").replace("8:41", "8:43")],
    );
    fs::write(&app, &original_app).unwrap();
    fs::write(&types, &original_types).unwrap();
    let clean = check(project.path(), &checker, "original", &[]);
    fs::write(&app, original_app.replace("item.title", "item.missing")).unwrap();
    check(project.path(), &checker, "typed-negative", &[MISSING]);
    fs::write(&app, &original_app).unwrap();
    assert_eq!(check(project.path(), &checker, "repaired", &[]), clean);
    fs::write(&types, original_types.replace("  empty?: () => any\n", "")).unwrap();
    check(project.path(), &checker, "without-empty", &[]);
    fs::write(&app, original_app.replace("item.title", "item.missing")).unwrap();
    check(
        project.path(),
        &checker,
        "without-empty-negative",
        &[MISSING],
    );
    fs::write(&types, &original_types).unwrap();
    let declaration = "const key = 'title-label' as `${keyof T & string}-label`";
    fs::write(
        &app,
        original_app.replace(declaration, "const key = 'empty' as const"),
    )
    .unwrap();
    check(project.path(), &checker, "computed-empty", &[UNKNOWN]);
    fs::write(
        &app,
        original_app.replace(
            declaration,
            "const key = 'title-label' as 'empty' | `${keyof T & string}-label`",
        ),
    )
    .unwrap();
    check(project.path(), &checker, "ambiguous-name", &[UNKNOWN]);
    fs::write(&app, &original_app).unwrap();
    fs::write(&types, &original_types).unwrap();
    assert_eq!(check(project.path(), &checker, "final-repair", &[]), clean);
}

const MISSING: &str = "error:8:41 [TS2339] Property 'missing' does not exist on type 'T'. (source: <template #[key]=\"{ item }\">{{ item.missing }}</template>)";

const UNKNOWN: &str = "error:8:25 [TS2339] Property 'item' does not exist on type 'unknown'. (source: <template #[key]=\"{ item }\">{{ item.title }}</template>)";
