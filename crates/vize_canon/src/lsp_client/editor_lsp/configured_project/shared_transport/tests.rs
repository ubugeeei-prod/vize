use super::{prefers_disk_documents, supports_shared_editor_project};
use std::path::Path;

#[test]
fn shared_editor_attachment_keeps_sync_fake_and_absent_config_fallbacks() {
    let root = tempfile::tempdir().unwrap();
    let config = root.path().join("tsconfig.json");
    assert!(!supports_shared_editor_project(
        "/workspace/.bin/tsgo",
        &config
    ));
    std::fs::write(&config, "{}").unwrap();
    for executable in ["corsa", "/tmp/fake-api.sh", "/tmp/fake-api.py"] {
        assert!(!supports_shared_editor_project(executable, &config));
    }
    assert_eq!(
        supports_shared_editor_project("/workspace/.bin/tsgo", &config),
        cfg!(unix)
    );
    assert!(!supports_shared_editor_project(
        "/workspace/.bin/tsgo",
        root.path()
    ));
    assert!(!supports_shared_editor_project(
        "/workspace/.bin/tsgo",
        Path::new("/absent/config.json")
    ));
}

/// Refuse an attachment through `executable` and report whether the storage it
/// was given is still there once its owner is gone.
#[cfg(unix)]
fn storage_remains_after_refusal(executable: &Path) -> bool {
    use crate::lsp_client::session_storage::SessionStorage;
    const APP: &str = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/editor-refused-attachment-storage/App.vue.txt"
    );
    const CONFIG: &str = include_str!(
        "../../../../../../../tests/_fixtures/differential/typechecker/editor-refused-attachment-storage/tsconfig.json.txt"
    );
    let project = tempfile::tempdir().unwrap();
    let config = project.path().join("tsconfig.json");
    std::fs::create_dir(project.path().join("src")).unwrap();
    std::fs::write(project.path().join("src/App.vue"), APP).unwrap();
    std::fs::write(&config, CONFIG).unwrap();
    let storage = SessionStorage::new(project.path()).unwrap();
    let owned = storage.root().parent().unwrap().to_path_buf();
    let outcome = super::spawn_shared_editor_project(
        executable.to_str().unwrap(),
        project.path(),
        project.path(),
        &config,
        &storage,
        None,
    );
    assert!(outcome.is_err());
    drop(storage);
    let remains = owned.exists();
    let _ = std::fs::remove_dir_all(owned);
    remains
}

#[cfg(unix)]
#[test]
fn a_refused_attachment_releases_its_storage_and_a_failed_spawn_keeps_it() {
    use std::os::unix::fs::PermissionsExt;
    let programs = tempfile::tempdir().unwrap();
    let refusing = programs.path().join("refuse-api-attachment.mjs");
    std::fs::write(
        &refusing,
        include_str!("../../../../../tests/programs/refuse-api-attachment.js.in"),
    )
    .unwrap();
    std::fs::set_permissions(&refusing, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert!(!storage_remains_after_refusal(&refusing));
    assert!(storage_remains_after_refusal(
        &programs.path().join("missing")
    ));
}

#[cfg(target_os = "linux")]
mod native;

#[cfg(target_os = "linux")]
mod logical_currentness;

#[test]
fn only_an_authored_workspace_keeps_explicit_overlays_for_every_document() {
    // (materialized, shared, authored) -> admits exact disk baselines
    let cases = [
        ((false, false, true), false),
        ((true, false, true), true),
        ((false, true, true), true),
        ((false, false, false), true),
        ((true, true, false), true),
    ];
    for ((materialized, shared, authored), expected) in cases {
        assert_eq!(
            prefers_disk_documents(materialized, shared, authored),
            expected,
            "materialized={materialized} shared={shared} authored={authored}"
        );
    }
}
