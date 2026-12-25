//! Non-Vue constructors keep open attributes while declared Vue props remain checked.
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
    let capture = workspace_root().join("target/differential/global-html-element-contract");
    fs::create_dir_all(&capture).unwrap();
    fs::write(capture.join(format!("{name}.stdout")), &output.stdout).unwrap();
    fs::write(capture.join(format!("{name}.stderr")), &output.stderr).unwrap();
    let report: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        output.status.code(),
        Some(i32::from(!diagnostics.is_empty())),
        "{report}"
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
fn global_html_element_registration_accepts_attributes_without_relaxing_vue_props() {
    let Some(checker) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = tempfile::tempdir().unwrap();
    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker/global-html-element-attributes-14794");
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
    let original_app = fs::read(&app).unwrap();
    let original_global = fs::read(&global).unwrap();
    let clean = check(project.path(), &checker, "original", &[]);
    fs::write(&global, "import 'vue'\nimport type { DefineComponent } from 'vue'\ndeclare module 'vue' {\n  interface GlobalComponents {\n    'demo-panel': DefineComponent<{ scale: string }>\n  }\n}\n").unwrap();
    fs::write(&app, "<template><demo-panel scale=\"two\" /></template>\n").unwrap();
    check(project.path(), &checker, "typed-positive", &[]);
    fs::write(&app, "<template><demo-panel :scale=\"2\" /></template>\n").unwrap();
    check(
        project.path(),
        &checker,
        "typed-negative",
        &[
            "error:1:24 [TS2322] Type 'number' is not assignable to type 'string'. (source: <template><demo-panel :scale=\"2\" /></template>)",
        ],
    );
    fs::write(&app, original_app).unwrap();
    fs::write(&global, original_global).unwrap();
    assert_eq!(check(project.path(), &checker, "repaired", &[]), clean);
}
