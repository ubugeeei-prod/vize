//! Explicit Batch config ownership in the diagnosing LSP's shared session.

use super::{EditorLspSession, project_configuration::ConfigurationError};
use corsa::{
    api::{ApiDialect, UpdateSnapshotParams},
    runtime::block_on,
};
use lsp_types::{
    DidCloseTextDocumentParams, DidOpenTextDocumentParams, TextDocumentIdentifier,
    TextDocumentItem, Uri,
    notification::{DidCloseTextDocument, DidOpenTextDocument},
};
use std::{path::Path, str::FromStr};
use vize_shared_lib::{String, cstr};

mod shared_transport;

/// Why a configured editor did not start, and whether the process it started
/// is gone. An owner keeps the storage of a process it could not retire.
pub(super) struct StartupFailure {
    error: String,
    retired: Result<(), String>,
}

impl StartupFailure {
    fn into_error(self) -> String {
        self.error
    }
}

pub(in crate::lsp_client) use shared_transport::try_shared_editor_project;

impl EditorLspSession {
    pub(super) fn spawn_with_config(
        executable: &str,
        cwd: &Path,
        project_root: &Path,
        config: Option<&Path>,
    ) -> Result<Self, String> {
        Self::spawn_configured(executable, cwd, project_root, config, false)
            .map_err(StartupFailure::into_error)
    }

    pub(super) fn spawn_with_startup_configuration(
        executable: &str,
        cwd: &Path,
        project_root: &Path,
        config: &Path,
    ) -> Result<Self, StartupFailure> {
        Self::spawn_configured(executable, cwd, project_root, Some(config), true)
    }

    fn spawn_configured(
        executable: &str,
        cwd: &Path,
        project_root: &Path,
        config: Option<&Path>,
        apply_startup_configuration: bool,
    ) -> Result<Self, StartupFailure> {
        if let Some(config) = config {
            validate_config_path(config).map_err(|error| StartupFailure {
                error,
                retired: Ok(()),
            })?;
        }
        // A failed spawn can leave a process it did not report.
        let mut session =
            Self::spawn(executable, cwd, project_root).map_err(|error| StartupFailure {
                retired: Err(error.clone()),
                error,
            })?;
        if let Some(config) = config
            && let Err(error) =
                session.open_explicit_project(config, project_root, apply_startup_configuration)
        {
            // Startup errors use the same owner-before-attachment cleanup.
            let retired = session.shutdown();
            return Err(StartupFailure { error, retired });
        }
        Ok(session)
    }

    fn open_explicit_project(
        &mut self,
        config: &Path,
        project_root: &Path,
        apply_startup_configuration: bool,
    ) -> Result<(), String> {
        let config_path = config;
        let config = config
            .to_str()
            .ok_or_else(|| cstr!("Explicit Corsa project path is not UTF-8"))?;
        // Retain the actual LSP attachment before opening, including errors.
        // Closing a snapshot does not release this session's project ref.
        self.configured_api = Some(self.attach_api().map_err(configuration_error)?);
        if apply_startup_configuration {
            self.apply_startup_configuration(Path::new(config))?;
        }
        let api = self
            .configured_api
            .as_ref()
            .ok_or_else(|| cstr!("Explicit Corsa project attachment is missing"))?;
        let snapshot = block_on(api.client.update_snapshot(UpdateSnapshotParams {
            open_project: Some(config.into()),
            file_changes: None,
            overlay_changes: None,
        }))
        .map_err(|error| cstr!("Cannot open explicit diagnosing project: {error}"))?;
        block_on(snapshot.release())
            .map_err(|error| cstr!("Cannot release diagnosing startup snapshot: {error}"))?;
        // The editor finds a configuration at the root of the project by itself.
        if api.client.dialect() == Some(ApiDialect::DerivedSnapshots)
            && config_path.parent() != Some(project_root)
            && config_path.file_name() == Some("tsconfig.json".as_ref())
        {
            self.load_nested_project(config_path)?;
        }
        Ok(())
    }

    /// TypeScript 7.1 opens a project of the API in the API's own graph. Its
    /// editor looks for a configuration in the directories above a document
    /// and among the projects it has loaded. A document beside `config` makes
    /// it load that project, which then answers for each file it contains.
    fn load_nested_project(&self, config: &Path) -> Result<(), String> {
        let uri = crate::file_uri::path_to_file_uri(&config.with_file_name(".vize-project.ts"));
        let uri = Uri::from_str(uri.as_str())
            .map_err(|error| cstr!("Invalid diagnosing project URI: {error}"))?;
        self.client
            .notify::<DidOpenTextDocument>(DidOpenTextDocumentParams {
                text_document: TextDocumentItem::new(
                    uri.clone(),
                    "typescript".into(),
                    1,
                    "export {};\n".into(),
                ),
            })
            .and_then(|()| {
                self.client
                    .notify::<DidCloseTextDocument>(DidCloseTextDocumentParams {
                        text_document: TextDocumentIdentifier::new(uri),
                    })
            })
            .map_err(|error| cstr!("Cannot load explicit diagnosing project: {error}"))
    }

    #[cfg(any(test, feature = "test-support"))]
    pub fn configured_project_receipt(&self, uri: &str) -> Result<serde_json::Value, String> {
        let api = self
            .configured_api
            .as_ref()
            .ok_or_else(|| cstr!("No retained diagnosing project attachment"))?;
        let snapshot = block_on(api.client.update_snapshot(Default::default()))
            .map_err(|error| cstr!("Cannot observe diagnosing snapshot: {error}"))?;
        let result = (|| {
            let project =
                block_on(snapshot.get_default_project_for_file(
                    super::super::session::uri_document_identifier(uri),
                ))
                .map_err(|error| cstr!("Cannot observe diagnosing project: {error}"))?
                .ok_or_else(|| cstr!("The diagnosing document has no default project"))?;
            let parsed = block_on(api.client.parse_config_file(
                corsa::api::DocumentIdentifier::from(project.config_file_name.as_str()),
            ))
            .map_err(|error| cstr!("Cannot observe normalized diagnosing config: {error}"))?;
            let source_request =
                serde_json::json!({"snapshot":snapshot.handle,"project":project.id});
            let source_response = match block_on(
                api.client
                    .raw_json_request("getSourceFileNames", source_request.clone()),
            ) {
                Ok(value) => serde_json::json!({"status":"ok","wholeResponse":value}),
                Err(error) => serde_json::json!({"status":"error","wholeError":cstr!("{error}")}),
            };
            Ok(serde_json::json!({
                "project": project, "snapshotProjects": snapshot.projects,
                "normalizedRequestedOptions": parsed.options,
                "normalizedRequestedFiles": parsed.file_names,
                "attachment": api.session,
                "sourceFileNamesRequest": source_request,
                "sourceFileNamesResponse": source_response,
            }))
        })();
        let cleanup = block_on(snapshot.release())
            .map_err(|error| cstr!("Cannot release diagnosing observation: {error}"));
        match (result, cleanup) {
            (Ok(receipt), Ok(())) => Ok(receipt),
            (Err(error), _) | (_, Err(error)) => Err(error),
        }
    }
}

fn validate_config_path(config: &Path) -> Result<(), String> {
    if !config.is_absolute() || !config.is_file() {
        return Err(cstr!(
            "Explicit Corsa project configuration is not an absolute existing file: {}",
            config.display()
        ));
    }
    Ok(())
}

pub(super) fn configuration_error(error: ConfigurationError) -> String {
    match error {
        ConfigurationError::Communication(error) => error,
        ConfigurationError::Unconfigured => cstr!("Explicit diagnosing project is unconfigured"),
        ConfigurationError::Changed => cstr!("Explicit diagnosing project options changed"),
        #[cfg(not(unix))]
        ConfigurationError::Unsupported => {
            super::super::EXPLICIT_CONFIG_ATTACHMENT_UNSUPPORTED.into()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explicit_project_refuses_absent_relative_and_directory_config_paths() {
        let root = tempfile::tempdir().unwrap();
        let absent = root.path().join("absent.json");
        for config in [Path::new("tsconfig.json"), root.path(), &absent] {
            assert!(validate_config_path(config).is_err());
        }
        let config = root.path().join("tsconfig.json");
        std::fs::write(&config, "{}").unwrap();
        validate_config_path(&config).unwrap();
    }
}
