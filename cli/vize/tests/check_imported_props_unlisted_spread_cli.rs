#![cfg(test)]
//! `defineProps(pickerProps)` with an imported object whose spread the batch
//! cannot list (`...useAriaProps(['ariaLabel'])`, a computed factory result)
//! types the component from the checker's `typeof pickerProps`, like a
//! declarations-only package: a partial listing hid the spread props from the
//! template and the parent.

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
            "/../../tests/_fixtures/differential/typechecker/imported-props-unlisted-spread/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 5] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/aria.ts", fixture!("src/aria.ts.txt")),
    ("src/props.ts", fixture!("src/props.ts.txt")),
    ("src/Picker.vue", fixture!("src/Picker.vue.txt")),
    ("src/Parent.vue", fixture!("src/Parent.vue.txt")),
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
        .join(cstr!("imported-props-unlisted-spread-{}", std::process::id()).as_str());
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
fn unlisted_spread_props_reach_template_and_parent() {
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
    // Before, the template reported `ariaLabel` missing on the instance.
    assert_eq!(
        diagnostics,
        [(
            "Parent.vue",
            "error:7:12 [TS2322] Type 'number' is not assignable to type 'string'. (source: <Picker :size=\"1\" />; binding: 'size')"
        )],
        "{stdout}"
    );
    let _ = std::fs::remove_dir_all(project_root);
}
