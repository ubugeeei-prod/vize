#![cfg(test)]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]
//! Warm `vize check` runs reuse Corsa's build info. A module augmentation that
//! joins, changes or leaves the program must still recheck the unchanged
//! files that depend on it, exactly like a cold run.
use crate::support::corsa_path;
use crate::support::corsa_requirement;
use crate::support::vue_stub;

use std::{
    path::{Path, PathBuf},
    process::Command,
};

use vize_shared_lib::cstr;

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/incremental-module-augmentation/",
            $name
        ))
    };
}

const TSCONFIG: &str = r#"{
  "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "bundler", "noEmit": true },
  "include": ["src/**/*"]
}"#;

const MISSING_FROM_NOW: &str =
    "error:3:31 [TS2339] Property 'fromNow' does not exist on type 'Dayjs'.";

#[test]
fn warm_runs_follow_module_augmentations_joining_changing_and_leaving_the_program() {
    let Some(corsa_path) =
        corsa_requirement::required_or_skip(corsa_path::resolve(&workspace_root()))
    else {
        return;
    };
    let project = ProjectCase::new();
    let steps: [(&str, &str, &[&str]); 7] = [
        ("plain", fixture!("main-plain.ts.txt"), &[MISSING_FROM_NOW]),
        (
            "unchanged",
            fixture!("main-plain.ts.txt"),
            &[MISSING_FROM_NOW],
        ),
        ("plugin joins", fixture!("main-plugin.ts.txt"), &[]),
        (
            "plugin leaves",
            fixture!("main-plain.ts.txt"),
            &[MISSING_FROM_NOW],
        ),
        (
            "local augmentation joins",
            fixture!("main-augmenting.ts.txt"),
            &[],
        ),
        (
            "local augmentation changes",
            fixture!("main-augmenting-other.ts.txt"),
            &[MISSING_FROM_NOW],
        ),
        (
            "unchanged",
            fixture!("main-augmenting-other.ts.txt"),
            &[MISSING_FROM_NOW],
        ),
    ];
    for (step, main, expected) in steps {
        project.write("src/main.ts", main);
        let (status, json) = project.check(&corsa_path);
        assert_eq!(app_diagnostics(&json), expected, "{step}: {json:#}");
        assert_eq!(
            status,
            Some(i32::from(!expected.is_empty())),
            "{step}: {json:#}"
        );
    }
}

struct ProjectCase {
    root: PathBuf,
}

impl ProjectCase {
    fn new() -> Self {
        let case_id = cstr!("check-incremental-augmentation-{}", std::process::id());
        let root = workspace_root()
            .join("target")
            .join("vize-tests")
            .join("tests")
            .join(case_id.as_str());
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("src")).unwrap();
        vue_stub::install_vue_jsx_type_stub(&root);
        let case = Self { root };
        case.write("tsconfig.json", TSCONFIG);
        case.write("src/App.vue", fixture!("App.vue.txt"));
        case.write(
            "node_modules/dayjs/package.json",
            fixture!("dayjs-package.json.txt"),
        );
        case.write(
            "node_modules/dayjs/index.d.ts",
            fixture!("dayjs-index.d.ts.txt"),
        );
        case.write(
            "node_modules/dayjs/plugin/relativeTime.d.ts",
            fixture!("dayjs-relativeTime.d.ts.txt"),
        );
        case
    }

    fn write(&self, path: &str, source: &str) {
        let path = self.root.join(path);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, source).unwrap();
    }

    fn check(&self, corsa_path: &str) -> (Option<i32>, serde_json::Value) {
        let output = Command::new(env!("CARGO_BIN_EXE_vize"))
            .current_dir(&self.root)
            .env("CORSA_PATH", corsa_path)
            .args(["check", "--format", "json"])
            .output()
            .unwrap();
        let json = serde_json::from_slice(&output.stdout).unwrap_or_else(|error| {
            panic!(
                "check output is not JSON: {error}\n{}\n{}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            )
        });
        (output.status.code(), json)
    }
}

impl Drop for ProjectCase {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

fn app_diagnostics(json: &serde_json::Value) -> Vec<&str> {
    json["files"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|file| file["file"] == "src/App.vue")
        .flat_map(|file| file["diagnostics"].as_array().into_iter().flatten())
        .filter_map(serde_json::Value::as_str)
        .collect()
}

fn workspace_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .expect("workspace root should exist")
        .to_path_buf()
}
