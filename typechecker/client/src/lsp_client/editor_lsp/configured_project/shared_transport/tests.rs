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

#[cfg(unix)]
#[test]
fn attached_project_tracks_an_unsaved_return_type_and_its_repair() {
    use crate::lsp_client::{CorsaProjectClient, session::uri_document_identifier};
    use corsa::runtime::block_on;
    use davinci_test_support::original_diagnosing_process as control;
    if !control::enabled() {
        return;
    }
    let inputs = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/_fixtures/differential/typechecker/attached-project-14946");
    let root = tempfile::tempdir().unwrap();
    for file in ["source.ts", "shared.js", "tsconfig.json"] {
        std::fs::copy(
            inputs.join(vize_shared_lib::cstr!("{file}.txt").as_str()),
            root.path().join(file),
        )
        .unwrap();
    }
    let original = std::fs::read_to_string(inputs.join("source.ts.txt")).unwrap();
    let edited = std::fs::read_to_string(inputs.join("edited.ts.txt")).unwrap();
    let native = control::runtime();
    let root = root.path().canonicalize().unwrap();
    let mut client = CorsaProjectClient::new_for_editor_workspace(native.to_str(), &root).unwrap();
    assert!(client.project_session_attached_to_editor);
    let uri = crate::file_uri::path_to_file_uri(&root.join("source.ts"));
    let mut held = None;
    for (source, expected) in [
        (&original, "() => string"),
        (&edited, "() => number"),
        (&original, "() => string"),
    ] {
        client.did_change(&uri, source).unwrap();
        let session = client.project_session().unwrap();
        if source == &edited {
            held = Some((
                session.client().clone(),
                session.snapshot_lease(),
                session.project().id.clone(),
                source.find("answer").unwrap() as u32,
            ));
        }
        let ty = block_on(session.get_type_at_position(
            uri_document_identifier(&uri),
            source.find("answer").unwrap() as u32,
        ))
        .unwrap()
        .unwrap();
        assert_eq!(
            block_on(session.type_to_string(ty.id, None, None)).unwrap(),
            expected
        );
    }
    let (api, old, project, offset) = held.unwrap();
    let ty = block_on(api.get_type_at_position(
        old.handle.clone(),
        project.clone(),
        uri_document_identifier(&uri),
        offset,
    ))
    .unwrap()
    .unwrap();
    assert_eq!(
        block_on(api.type_to_string(old.handle.clone(), project, ty.id, None, None)).unwrap(),
        "() => number"
    );
    assert_eq!(
        std::fs::read_to_string(root.join("source.ts")).unwrap(),
        original
    );
    drop(old);
    drop(api);
    client.shutdown().unwrap();
}
