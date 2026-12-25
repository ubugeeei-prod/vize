#![cfg(all(test, unix))]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
//! A `vize check` whose Corsa CLI dies falls back to the project session. A
//! session that gave up comparing types must fail the run, not report.
use crate::support::corsa_path;
use crate::support::corsa_requirement;
use crate::support::vue_stub;

use std::{
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{Command, Output},
};

use vize_shared_lib::cstr;

const APP: &str = include_str!(concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/_fixtures/differential/typechecker/degraded-session-result/App.vue.txt"
));

const TSCONFIG: &str = r#"{
  "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler", "noEmit": true },
  "include": ["src/**/*"]
}"#;

#[test]
fn a_degraded_session_reports_the_cli_diagnostics_or_fails_the_run() {
    let Some(corsa_path) =
        corsa_requirement::required_or_skip(corsa_path::resolve(&workspace_root()))
    else {
        return;
    };
    let project = ProjectCase::new();

    let clean = project.check(&corsa_path);
    let degraded = project.check(&project.degraded(&corsa_path, "faithful"));
    for output in [&clean, &degraded] {
        assert_eq!(
            app_diagnostics(output),
            ["error:2:7 [TS2322] Type 'string' is not assignable to type 'number'."]
        );
        assert_eq!(output.status.code(), Some(1));
    }

    let exhausted = project.check(&project.degraded(&corsa_path, "exhausted"));
    assert_eq!(exhausted.status.code(), Some(1));
    assert_eq!(String::from_utf8_lossy(&exhausted.stdout), "");
    let stderr = String::from_utf8_lossy(&exhausted.stderr);
    assert_eq!(
        stderr.lines().last(),
        Some(
            "Same-config native diagnostic completion failed: corsa error (exit code 1): the project session gave up comparing types (1 TS2859 diagnostics), so its result is incomplete and was discarded"
        ),
        "{stderr}"
    );
}

struct ProjectCase {
    root: PathBuf,
}

impl ProjectCase {
    fn new() -> Self {
        let case_id = cstr!("check-degraded-session-{}", std::process::id());
        let root = workspace_root()
            .join("target")
            .join("vize-tests")
            .join("tests")
            .join(case_id.as_str());
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("src")).unwrap();
        vue_stub::install_vue_jsx_type_stub(&root);
        std::fs::write(root.join("tsconfig.json"), TSCONFIG).unwrap();
        std::fs::write(root.join("src/App.vue"), APP).unwrap();
        Self { root }
    }

    fn degraded(&self, corsa_path: &str, mode: &str) -> String {
        let program = self.root.join(cstr!("{mode}-corsa.cjs").as_str());
        let source = cstr!(
            include_str!("programs/degrade-corsa.cjs.in"),
            serde_json::json!(corsa_path),
            serde_json::json!(mode)
        );
        std::fs::write(&program, source.as_str()).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        program.to_string_lossy().into_owned()
    }

    fn check(&self, corsa_path: &str) -> Output {
        Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(&self.root)
            .env("CORSA_PATH", corsa_path)
            .args(["check", "--quiet", "--format", "json"])
            .output()
            .unwrap()
    }
}

impl Drop for ProjectCase {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn app_diagnostics(output: &Output) -> Vec<String> {
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap_or_else(|error| {
        panic!(
            "check output is not JSON: {error}\n{}",
            String::from_utf8_lossy(&output.stderr)
        )
    });
    json["files"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|file| file["diagnostics"].as_array().into_iter().flatten())
        .filter_map(serde_json::Value::as_str)
        .map(str::to_owned)
        .collect()
}

fn workspace_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .expect("workspace root should exist")
        .to_path_buf()
}
