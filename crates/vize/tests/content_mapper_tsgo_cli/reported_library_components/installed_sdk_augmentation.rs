//! Installed SDK and mapper regressions reported in #14187 and #14188.

use super::{
    Path, PathBuf, TSGO_ENV, assert_success, check_project, install_inputs,
    install_mapper_manifest, install_vue_package, output_text, workspace_root,
};
use serde_json::json;

fn copy_declarations(source: &Path, destination: &Path) {
    std::fs::create_dir_all(destination).unwrap();
    for entry in std::fs::read_dir(source).unwrap() {
        let entry = entry.unwrap();
        if entry.file_type().unwrap().is_dir() {
            if entry.file_name() == "generated" {
                copy_declarations(&entry.path(), &destination.join(entry.file_name()));
            }
        } else if [".d.ts", ".d.mts", ".d.cts"]
            .iter()
            .any(|suffix| entry.file_name().to_string_lossy().ends_with(suffix))
        {
            std::fs::copy(entry.path(), destination.join(entry.file_name())).unwrap();
        }
    }
}

fn install_sdk(project: &Path) {
    let source = workspace_root().join("npm/cli");
    let destination = project.join("node_modules/vize");
    copy_declarations(&source, &destination);
    let mut manifest: serde_json::Value =
        serde_json::from_slice(&std::fs::read(source.join("package.json")).unwrap()).unwrap();
    // Exercise the shipped SDK graph and ABI qualification with the source
    // mapper binary, rather than the inline-only minimal test manifest.
    manifest["typescript"]["contentMapper"]["exec"] =
        json!([env!("CARGO_BIN_EXE_vize"), "content-mapper"]);
    std::fs::write(
        destination.join("package.json"),
        serde_json::to_vec_pretty(&manifest).unwrap(),
    )
    .unwrap();
}

#[test]
fn installed_wrapper_props_and_augmented_dynamic_events() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping installed SDK regressions: {TSGO_ENV} is not set");
        return;
    };
    let cases = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    for (fixture, file, from, to, code, sdk) in [
        (
            "installed-wrapper-props-14187",
            "App.vue",
            "hydrate-on-idle",
            "not-a-prop-xyz",
            2353,
            true,
        ),
        (
            "augmented-dynamic-component-14188",
            "App.vue",
            "emit('click', $event)",
            "emit('click', 123)",
            2345,
            true,
        ),
        (
            "augmented-dynamic-component-14188",
            "App.vue",
            "emit('click', $event)",
            "emit('click', 123)",
            2345,
            false,
        ),
    ] {
        let project = tempfile::Builder::new()
            .prefix(&format!("{fixture}-{sdk}-"))
            .tempdir_in(&cases)
            .unwrap();
        let inputs = workspace_root()
            .join("tests/_fixtures/differential/typechecker")
            .join(fixture);
        install_inputs(&inputs, project.path());
        // Foo.tsx.txt is retained for the separate installed declaration test;
        // this test generates the projection from Foo.vue itself.
        let frozen = project.path().join("Foo.tsx");
        if frozen.is_file() {
            std::fs::remove_file(frozen).unwrap();
        }
        if sdk {
            install_sdk(project.path());
        } else {
            install_mapper_manifest(project.path());
        }
        install_vue_package(project.path());
        let config = project.path().join("tsconfig.json");
        let mut value: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&config).unwrap()).unwrap();
        value["contentMappers"] = json!([{ "package": "vize", "extensions": [".vue"] }]);
        std::fs::write(config, serde_json::to_vec_pretty(&value).unwrap()).unwrap();
        assert_success(&check_project(&tsgo, project.path(), "tsconfig.json"));
        let target = project.path().join(file);
        let original = std::fs::read_to_string(&target).unwrap();
        assert_eq!(original.matches(from).count(), 1);
        std::fs::write(&target, original.replace(from, to)).unwrap();
        let wrong = check_project(&tsgo, project.path(), "tsconfig.json");
        let text = output_text(&wrong);
        assert_eq!(wrong.status.code(), Some(2), "{text}");
        assert_eq!(wrong.stderr, b"", "{text}");
        let diagnostics = std::str::from_utf8(&wrong.stdout)
            .unwrap()
            .lines()
            .filter_map(|line| line.split_once("error TS"))
            .map(|(_, message)| message.split_once(':').unwrap().0.parse::<u32>().unwrap())
            .collect::<Vec<_>>();
        assert_eq!(diagnostics, vec![code], "{text}");
        std::fs::write(target, original).unwrap();
        assert_success(&check_project(&tsgo, project.path(), "tsconfig.json"));
    }
}
