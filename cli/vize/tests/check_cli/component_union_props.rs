//! A component chosen at runtime (`many ? Many : One`) has a union type. A prop
//! that only some of its members declare accepts an absent value.

use super::{create_cli_project, resolve_test_corsa_path};
use std::process::Command;

macro_rules! fixture {
    ($file:literal) => {
        include_str!(concat!(
            "../../../../tests/_fixtures/differential/typechecker/component-union-props/",
            $file,
            ".txt"
        ))
    };
}

// vue-tsc accepts every absent value here except the one for a component that
// is always `One`. It also accepts the wrong literals, which Vize reports.
#[test]
fn a_prop_only_some_union_members_declare_accepts_an_absent_value() {
    let Some(corsa_path) = resolve_test_corsa_path() else {
        return;
    };
    let project_root = create_cli_project(
        "component-union-props",
        &[
            ("src/One.vue", fixture!("One.vue")),
            ("src/Many.vue", fixture!("Many.vue")),
            ("src/App.vue", fixture!("App.vue")),
        ],
    );
    let vue = super::workspace_root().join("playground/node_modules/vue");
    super::symlink_path(
        &vue.canonicalize()
            .expect("component unions require frozen Playground Vue"),
        &project_root.join("node_modules/vue"),
    )
    .unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();
    let _ = std::fs::remove_dir_all(&project_root);
    assert_eq!(output.status.code(), Some(1), "{output:?}");
    let json: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    let diagnostics: Vec<_> = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| file["diagnostics"].as_array().unwrap())
        .map(|diagnostic| diagnostic.as_str().unwrap().split(']').next().unwrap())
        .collect();
    assert_eq!(
        diagnostics,
        [
            "error:16:17 [TS2322",
            "error:17:12 [TS2322",
            "error:18:45 [TS2322",
            "error:19:45 [TS2322",
            "error:20:17 [TS2322",
        ],
        "{json:#}"
    );
}
