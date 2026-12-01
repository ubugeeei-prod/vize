//! Real `nuxt prepare` contracts reported in #14192 and #14194.
use crate::support::corsa_requirement;
use std::path::{Path, PathBuf};
use std::process::Command;

fn install_inputs(source: &Path, destination: &Path) {
    std::fs::create_dir_all(destination).unwrap();
    for entry in std::fs::read_dir(source).unwrap() {
        let entry = entry.unwrap();
        if entry.file_type().unwrap().is_dir() {
            install_inputs(&entry.path(), &destination.join(entry.file_name()));
        } else if let Some(name) = entry
            .file_name()
            .to_str()
            .and_then(|name| name.strip_suffix(".txt"))
        {
            std::fs::copy(entry.path(), destination.join(name)).unwrap();
        }
    }
}

fn check(project: &Path, checker: &Path, expected: Vec<(&str, u32)>) {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(project)
        .args(["check", "--format", "json", "--corsa-path"])
        .arg(checker)
        .output()
        .unwrap();
    let stdout = std::str::from_utf8(&output.stdout).unwrap();
    let stderr = std::str::from_utf8(&output.stderr).unwrap();
    assert_eq!(
        output.status.code(),
        Some(if expected.is_empty() { 0 } else { 1 }),
        "{stdout}\n{stderr}"
    );
    let report: serde_json::Value = serde_json::from_str(stdout).unwrap();
    let actual = report["files"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|file| {
            file["diagnostics"]
                .as_array()
                .unwrap()
                .iter()
                .map(move |diagnostic| {
                    let code = diagnostic
                        .as_str()
                        .unwrap()
                        .split_once("[TS")
                        .unwrap()
                        .1
                        .split_once(']')
                        .unwrap()
                        .0
                        .parse::<u32>()
                        .unwrap();
                    (file["file"].as_str().unwrap(), code)
                })
        })
        .collect::<Vec<_>>();
    assert_eq!(actual, expected, "{stdout}\n{stderr}");
    assert_eq!(report["errorCount"], actual.len());
    assert_eq!(report["warningCount"], 0);
}

#[test]
fn prepared_nuxt_config_and_fetch_keep_native_declaration_contracts() {
    let Some(checker) = corsa_requirement::required_or_skip::<PathBuf>(None) else {
        return;
    };
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap();
    let modules = root.join("npm/framework/nuxt/node_modules");
    let nuxt_cli = modules.join("nuxt/bin/nuxt.mjs");
    assert!(
        nuxt_cli.is_file(),
        "install workspace dependencies before this Nuxt oracle"
    );
    let project = tempfile::tempdir().unwrap();
    let fixture = root
        .join("tests/_fixtures/differential/typechecker/prepared-nuxt-declarations-14192-14194");
    install_inputs(&fixture, project.path());
    #[cfg(unix)]
    std::os::unix::fs::symlink(&modules, project.path().join("node_modules")).unwrap();
    #[cfg(windows)]
    junction::create(&modules, project.path().join("node_modules")).unwrap();
    let prepare = Command::new("node")
        .arg(nuxt_cli)
        .arg("prepare")
        .current_dir(project.path())
        .output()
        .unwrap();
    assert_eq!(
        prepare.status.code(),
        Some(0),
        "{}\n{}",
        String::from_utf8_lossy(&prepare.stdout),
        String::from_utf8_lossy(&prepare.stderr)
    );
    check(project.path(), &checker, vec![]);
    for (file, before, after) in [
        ("nuxt.config.ts", "path: '/extra'", "path: 123"),
        (
            "app/composables/useRequest.ts",
            "$fetch<{ id: string }>",
            "$fetch<{ id: number }>",
        ),
    ] {
        let target = project.path().join(file);
        let original = std::fs::read_to_string(&target).unwrap();
        assert_eq!(original.matches(before).count(), 1);
        std::fs::write(&target, original.replacen(before, after, 1)).unwrap();
        check(project.path(), &checker, vec![(file, 2322)]);
        std::fs::write(target, original).unwrap();
        check(project.path(), &checker, vec![]);
    }
}
