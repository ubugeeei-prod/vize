#![cfg(test)]
//! A template expression that spreads a call into another call
//! (`join(...sizes('xs', xs))`) reads the names inside the spread like any
//! other argument. An Options API component reads its props off the instance,
//! so a prop named only there must still be declared for the template.

use crate::support::corsa_requirement;

use std::{
    path::{Path, PathBuf},
    process::Command,
};

use vize_shared_lib::cstr;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/options-spread-argument-reads/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 3] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/props.ts", fixture!("src/props.ts.txt")),
    ("src/Col.vue", fixture!("src/Col.vue.txt")),
];

fn workspace_root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(Path::parent)
        .expect("workspace root should exist")
}

fn resolve_test_corsa_path() -> Option<PathBuf> {
    let root = workspace_root();
    [
        root.parent()?.join("corsa-bind/.cache/tsgo"),
        root.join("node_modules/.bin/tsgo"),
    ]
    .into_iter()
    .find(|candidate| candidate.exists())
}

/// Links each test package into a real `node_modules` directory; a
/// symlinked `node_modules` hides the project's diagnostics. The real Vue
/// lives in `tests/node_modules`; the workspace root has none, and without it
/// the props never reach the instance type.
fn mirror_workspace_node_modules(project_root: &Path) {
    let target = project_root.join("node_modules");
    std::fs::create_dir_all(&target).unwrap();
    let modules = workspace_root().join("tests/node_modules");
    assert!(
        modules.join("vue/package.json").exists(),
        "the test Vue must be installed in tests/node_modules"
    );
    let entries = std::fs::read_dir(modules).unwrap();
    for entry in entries.flatten() {
        if entry.file_name() == std::ffi::OsStr::new(".vize") {
            continue;
        }
        let link = target.join(entry.file_name());
        #[cfg(unix)]
        let _ = std::os::unix::fs::symlink(entry.path(), &link);
        #[cfg(windows)]
        let _ = std::os::windows::fs::symlink_dir(entry.path(), &link);
    }
}

fn create_project() -> PathBuf {
    let project_root = workspace_root()
        .join("target")
        .join("vize-tests")
        .join("tests")
        .join(cstr!("options-spread-argument-reads-{}", std::process::id()).as_str());
    let _ = std::fs::remove_dir_all(&project_root);
    std::fs::create_dir_all(&project_root).unwrap();
    mirror_workspace_node_modules(&project_root);
    for (path, source) in FILES {
        let file_path = project_root.join(path);
        if let Some(parent) = file_path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(file_path, source).unwrap();
    }
    project_root
}

#[test]
fn spread_call_arguments_read_instance_props() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project_root = create_project();
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&project_root)
        .env("CORSA_PATH", &corsa_path)
        .args(["check", ".", "--format", "json"])
        .output()
        .unwrap();
    let stdout = std::str::from_utf8(&output.stdout).unwrap();
    let json: serde_json::Value = serde_json::from_str(stdout).unwrap();
    let diagnostics = json["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| {
            let name = file["file"]
                .as_str()
                .unwrap()
                .rsplit(['/', '\\'])
                .next()
                .unwrap();
            file["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .map(move |diagnostic| (name, diagnostic.as_str().unwrap()))
        })
        .collect::<Vec<_>>();
    // Before, `xs` inside each spread reported a missing instance property.
    assert_eq!(
        diagnostics,
        [(
            "Col.vue",
            "error:3:30 [TS2345] Argument of type 'number' is not assignable to parameter of type 'string'. (source: <div :class=\"join(...sizes(1, xs))\" />; binding: 'class')"
        )],
        "{stdout}"
    );
    let _ = std::fs::remove_dir_all(project_root);
}
