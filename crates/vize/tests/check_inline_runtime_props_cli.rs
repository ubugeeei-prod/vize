#![cfg(test)]
//! `defineProps({ ...shared, ... })` names the props it spreads only through
//! the spread object. The batch reads that object from the import, so the
//! template and the parent see every prop, when the setup block uses
//! TypeScript-only syntax and when the import lives in the plain `<script>`.

use crate::support::corsa_requirement;

use std::{
    path::{Path, PathBuf},
    process::Command,
};

use vize_l0::cstr;

macro_rules! fixture {
    ($path:literal) => {
        include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/inline-runtime-props-spreads/",
            $path
        ))
    };
}

const FILES: [(&str, &str); 5] = [
    ("tsconfig.json", fixture!("tsconfig.json.txt")),
    ("src/shared.ts", fixture!("src/shared.ts.txt")),
    (
        "src/TypedValidator.vue",
        fixture!("src/TypedValidator.vue.txt"),
    ),
    (
        "src/PlainScriptImport.vue",
        fixture!("src/PlainScriptImport.vue.txt"),
    ),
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

/// Links each workspace package into a real `node_modules` directory; a
/// symlinked `node_modules` hides the project's diagnostics.
fn mirror_workspace_node_modules(project_root: &Path) {
    let target = project_root.join("node_modules");
    std::fs::create_dir_all(&target).unwrap();
    let Ok(entries) = std::fs::read_dir(workspace_root().join("node_modules")) else {
        return;
    };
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
        .join(cstr!("inline-runtime-props-spreads-{}", std::process::id()).as_str());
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
fn spread_runtime_props_reach_template_and_parent() {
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
    // Before, both children reported `tone` missing on the component instance
    // and the parent's wrong `tone` fell through unchecked.
    assert_eq!(
        diagnostics,
        [(
            "Parent.vue",
            "error:8:23 [TS2322] Type 'number' is not assignable to type 'string'. (source: <PlainScriptImport :tone=\"1\" />; binding: 'tone')"
        )],
        "{stdout}"
    );
    let _ = std::fs::remove_dir_all(project_root);
}
