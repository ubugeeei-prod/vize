//! Exact reported library projects, exercised through the source mapper and
//! a standard Content Mapper host, including wrong-input and repair controls.

use super::{
    TSGO_ENV, assert_success, check_project, install_mapper_manifest, install_vue_package,
    output_text, workspace_root,
};
use std::path::{Path, PathBuf};

mod generic_forwarded_default;
mod installed_sdk_augmentation;
mod public_instance_props;
mod public_slot_instance_ref;

fn install_inputs(source: &Path, destination: &Path) {
    std::fs::create_dir_all(destination).unwrap();
    for entry in std::fs::read_dir(source).unwrap() {
        let entry = entry.unwrap();
        let name = entry.file_name();
        if entry.path().is_dir() {
            install_inputs(&entry.path(), &destination.join(name));
        } else if let Some(name) = name.to_str().and_then(|name| name.strip_suffix(".txt")) {
            std::fs::copy(entry.path(), destination.join(name)).unwrap();
        }
    }
}

#[test]
fn augmented_listeners_and_installed_generic_slots_keep_their_contracts() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping reported library components: {TSGO_ENV} is not set");
        return;
    };
    let cases = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    let mut invalid_outputs = Vec::new();
    for (issue, file, from, to) in [
        (
            14177,
            "src/Parent.vue",
            "@click=\"onClick\"",
            "@notDeclared=\"onClick\"",
        ),
        (
            14178,
            "src/UseGenericList.vue",
            "item: Recipient",
            "item: { email: number }",
        ),
    ] {
        let fixture = workspace_root().join(format!(
            "tests/_fixtures/differential/typechecker/reported-library-components-{issue}"
        ));
        let project = tempfile::Builder::new()
            .prefix(&format!("reported-{issue}-"))
            .tempdir_in(&cases)
            .unwrap();
        install_inputs(&fixture, project.path());
        install_mapper_manifest(project.path());
        install_vue_package(project.path());
        assert_success(&check_project(&tsgo, project.path(), "tsconfig.vize.json"));
        let target = project.path().join(file);
        let original = std::fs::read_to_string(&target).unwrap();
        assert_eq!(original.matches(from).count(), 1);
        std::fs::write(&target, original.replace(from, to)).unwrap();
        let wrong = check_project(&tsgo, project.path(), "tsconfig.vize.json");
        assert!(
            !wrong.status.success(),
            "invalid control must fail: {}",
            output_text(&wrong)
        );
        invalid_outputs.push(format!("Issue #{issue}\n{}", output_text(&wrong)));
        std::fs::write(&target, original).unwrap();
        assert_success(&check_project(&tsgo, project.path(), "tsconfig.vize.json"));
    }
    insta::assert_snapshot!(
        "reported_library_invalid_inputs",
        invalid_outputs.join("\n")
    );
}

/// A library signature can accept the props and expose __ctx even when
/// TypeScript cannot infer its uninstantiated return type (#15194).
#[test]
fn library_menu_infers_item_from_props() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping generic menu: {TSGO_ENV} is not set");
        return;
    };
    let cases = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    let project = tempfile::tempdir_in(cases).unwrap();
    let fixture = workspace_root()
        .join("tests/_fixtures/differential/typechecker/reported-library-components-15194");
    install_inputs(&fixture, project.path());
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    let check = || check_project(&tsgo, project.path(), "tsconfig.vize.json");
    assert_success(&check());

    let probe = project.path().join("src/MenuProbe.vue");
    let source = std::fs::read_to_string(&probe).unwrap();
    assert_eq!(source.matches("item.id").count(), 1);
    std::fs::write(&probe, source.replace("item.id", "item.missing")).unwrap();
    let wrong = check();
    assert!(!wrong.status.success());
    insta::assert_snapshot!("generic_menu_missing_item_property", output_text(&wrong));
    std::fs::write(probe, source).unwrap();
    assert_success(&check());
}
