//! Opt-in real public SDK check; Actions supplies the installed executable.

use super::super::{Value, block_on, json, read};
use crate::{file_uri::path_to_file_uri, lsp_client::editor_lsp::EditorLspSession};
use corsa::api::{FileChangeSummary, FileChanges, UpdateSnapshotParams};

#[test]
#[ignore = "exact official native SDK supplied by Native project handles Actions"]
fn official_sdk_reports_error_repair_and_scoped_neighbor_with_the_same_owned_snapshot() {
    let runtime = std::env::var("VIZE_PROJECT_HANDLE_SDK").unwrap();
    let version = std::env::var("VIZE_PROJECT_HANDLE_VERSION").unwrap();
    let output = std::process::Command::new(&runtime)
        .arg("--version")
        .output()
        .unwrap();
    assert!(output.status.success());
    assert_eq!(
        std::str::from_utf8(&output.stdout).unwrap().trim(),
        vize_l0::cstr!("Version {version}").as_str()
    );
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().canonicalize().unwrap();
    let source = root.join("source.ts");
    let neighbor = root.join("neighbor.ts");
    let config = root.join("tsconfig.json");
    let invalid = "export const count: number = 'wrong';\n";
    std::fs::write(&source, invalid).unwrap();
    std::fs::write(&neighbor, "export const outside: string = 42;\n").unwrap();
    std::fs::write(&config, r#"{"compilerOptions":{"strict":true,"target":"ESNext","module":"ESNext","moduleResolution":"Bundler","types":[],"noEmit":true},"files":["source.ts","neighbor.ts"]}"#).unwrap();
    let mut editor =
        EditorLspSession::spawn_with_config(&runtime, &root, &root, Some(&config)).unwrap();
    let client = editor.configured_api.as_ref().unwrap().client.clone();
    let mut observations = Vec::<Value>::new();
    for (phase, text, count) in [
        ("error", invalid, 1),
        ("repair", "export const count: number = 1;\n", 0),
    ] {
        std::fs::write(&source, text).unwrap();
        let snapshot = block_on(client.update_snapshot(UpdateSnapshotParams {
            open_project: Some(config.to_str().unwrap().into()),
            file_changes: Some(FileChanges::Summary(FileChangeSummary {
                changed: vec![source.to_str().unwrap().into()],
                ..Default::default()
            })),
            overlay_changes: None,
        }))
        .unwrap();
        let project = snapshot.projects.first().unwrap();
        assert_eq!(std::path::Path::new(&project.config_file_name), config);
        let rows = read(&client, &snapshot, project, &path_to_file_uri(&source))
            .unwrap()
            .expect("source adapter must complete, never hide behind an unsupported result");
        assert_eq!(rows.len(), count);
        if count != 0 {
            assert_eq!(
                rows[0].diagnostic.code,
                Some(lsp_types::NumberOrString::Number(2322))
            );
        }
        let outside = read(&client, &snapshot, project, &path_to_file_uri(&neighbor))
            .unwrap()
            .unwrap();
        assert_eq!(
            outside.len(),
            1,
            "repair must not consume a neighbor's diagnostics"
        );
        assert_eq!(
            outside[0].diagnostic.code,
            Some(lsp_types::NumberOrString::Number(2322))
        );
        observations.push(json!({"phase":phase,"source":rows,"neighbor":outside}));
        block_on(snapshot.release()).unwrap();
    }
    // Match the established editor-owner shutdown order before closing its API reader.
    editor.shutdown().unwrap();
    block_on(client.close()).unwrap();
    let capture = std::env::var("VIZE_PROJECT_HANDLE_CAPTURE").unwrap();
    std::fs::write(
        capture,
        serde_json::to_vec_pretty(&json!({"version":version,"observations":observations})).unwrap(),
    )
    .unwrap();
}
