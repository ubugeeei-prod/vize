use std::path::{Path, PathBuf};

use super::ServerState;
use crate::server::state::config::host::{LoadedLspConfig, load_lsp_config_snapshot};
use crate::server::state::project_contexts::ProjectContextKey;

fn select(
    directory: &Path,
    project_root: Option<&Path>,
    config_source: Option<&Path>,
    configured: Option<&str>,
    key: Option<&ProjectContextKey>,
) -> LoadedLspConfig {
    let mut loaded = load_lsp_config_snapshot(Some(directory));
    assert!(loaded.valid);
    loaded.project.project_root = project_root.map(Path::to_path_buf);
    loaded.source_path = config_source.map(Path::to_path_buf);
    loaded.config.type_checker.tsconfig = configured.map(Into::into);
    let mut observations = vize_canon::ConfigurationObservations::default();
    ServerState::prepare_tsconfig_config_snapshot(directory, key, &mut loaded, &mut observations)
        .unwrap();
    loaded
}

fn selected(loaded: &LoadedLspConfig) -> PathBuf {
    PathBuf::from(loaded.config.type_checker.tsconfig.as_deref().unwrap())
}

#[test]
fn configured_project_uses_source_directory_and_preserves_explicit_owner_precedence() {
    let fixture = crate::test_support::tempdir().unwrap();
    let invocation = fixture.path().join("invocation");
    let settings = fixture.path().join("settings");
    std::fs::create_dir(&invocation).unwrap();
    std::fs::create_dir(&settings).unwrap();
    let source = settings.join("vite.config.mjs");
    let configured = settings.join("tsconfig.app.json");
    let override_path = invocation.join("tsconfig.leaf.json");
    for file in [&configured, &override_path] {
        std::fs::write(file, r#"{"files":[]}"#).unwrap();
    }
    assert_eq!(
        selected(&select(
            &invocation,
            None,
            Some(&source),
            Some("tsconfig.app.json"),
            None,
        )),
        configured,
    );
    let key = ProjectContextKey {
        root: invocation.clone(),
        tsconfig: Some(override_path.clone()),
        inferred: false,
    };
    assert_eq!(
        selected(&select(
            &invocation,
            None,
            Some(&source),
            Some("tsconfig.app.json"),
            Some(&key),
        )),
        override_path,
    );
}

#[test]
fn configuration_without_source_stays_relative_to_admission_directory() {
    let fixture = crate::test_support::tempdir().unwrap();
    let invocation = fixture.path().join("invocation");
    let project_root = fixture.path().join("selected-root");
    std::fs::create_dir(&invocation).unwrap();
    std::fs::create_dir(&project_root).unwrap();
    let selected_path = invocation.join("tsconfig.app.json");
    std::fs::write(&selected_path, r#"{"files":[]}"#).unwrap();
    assert_eq!(
        selected(&select(
            &invocation,
            Some(&project_root),
            None,
            Some("tsconfig.app.json"),
            None,
        )),
        selected_path,
    );
}

#[test]
fn conventional_project_precedence_and_inferred_ownership_stay_unchanged() {
    let fixture = crate::test_support::tempdir().unwrap();
    let invocation = fixture.path().join("invocation");
    let settings = fixture.path().join("settings");
    std::fs::create_dir(&invocation).unwrap();
    std::fs::create_dir(&settings).unwrap();
    let source = settings.join("vite.config.mjs");
    let root_js = invocation.join("jsconfig.json");
    std::fs::write(&root_js, r#"{"files":[]}"#).unwrap();
    std::fs::write(settings.join("tsconfig.json"), r#"{"files":[]}"#).unwrap();
    assert_eq!(
        selected(&select(&invocation, None, Some(&source), None, None)),
        root_js,
    );
    let inferred = ProjectContextKey {
        root: invocation.clone(),
        tsconfig: None,
        inferred: true,
    };
    assert!(
        select(&invocation, None, Some(&source), None, Some(&inferred))
            .config
            .type_checker
            .tsconfig
            .is_none()
    );
}
