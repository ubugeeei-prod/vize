use super::{
    CorsaProjectClient,
    lifecycle_setup::{
        link_canon_dependencies, workspace_config_path, write_materialized_project_tsconfig,
    },
    session::{ProjectSessionSpawnError, materialize_session_document, spawn_project_session},
    session_paths::{build_materialized_session_document_uri, preferred_materialized_document},
};
use crate::file_uri::file_uri_to_path;
use std::{
    path::{Path, PathBuf},
    sync::Arc,
};
use vize_carton::corsa_resolver::CorsaResolveRequest;
use vize_shared_lib::{String, cstr};

pub(super) fn resolve_corsa_executable(
    corsa_path: Option<&str>,
    working_dir: Option<&str>,
) -> Result<String, String> {
    let request = CorsaResolveRequest {
        explicit_path: corsa_path.map(Path::new),
        project_root: working_dir.map(Path::new),
    };

    vize_carton::corsa_resolver::resolve_corsa_executable(request)
        .map(|path| path.to_string_lossy().into())
        .map_err(|error| cstr!("{error}"))
}

impl CorsaProjectClient {
    pub(super) fn spawn_initialized_client(
        executable: &str,
        cwd: PathBuf,
        root_path: Option<PathBuf>,
        owned_storage: Option<Arc<super::session_storage::SessionStorage>>,
    ) -> Result<Self, String> {
        Self::spawn_initialized_client_with_config(executable, cwd, root_path, owned_storage, None)
    }

    pub(super) fn spawn_initialized_client_with_config(
        executable: &str,
        cwd: PathBuf,
        root_path: Option<PathBuf>,
        owned_storage: Option<Arc<super::session_storage::SessionStorage>>,
        config_path: Option<&Path>,
    ) -> Result<Self, String> {
        Self::spawn_initialized_client_with_transport(
            executable,
            cwd,
            root_path,
            owned_storage,
            config_path,
            false,
        )
    }

    pub(super) fn spawn_initialized_client_with_transport(
        executable: &str,
        cwd: PathBuf,
        root_path: Option<PathBuf>,
        owned_storage: Option<Arc<super::session_storage::SessionStorage>>,
        config_path: Option<&Path>,
        shared_editor_transport: bool,
    ) -> Result<Self, String> {
        let project_root = root_path.as_deref().unwrap_or(&cwd);
        let authored_workspace = owned_storage.is_none();
        let overlay_storage = match owned_storage {
            Some(storage) => storage,
            None => Arc::new(super::session_storage::SessionStorage::new(project_root)?),
        };
        let explicit_project_config = config_path.map(Path::to_path_buf);
        let config_path = selected_workspace_config(project_root, config_path);
        let shared = shared_editor_transport
            .then(|| {
                super::editor_lsp::configured_project::try_shared_editor_project(
                    executable,
                    &cwd,
                    project_root,
                    &config_path,
                    &overlay_storage,
                    None,
                )
            })
            .flatten();
        let (session, capabilities, editor_lsp) =
            if let Some((session, capabilities, editor)) = shared {
                (Some(session), capabilities, Some(editor))
            } else {
                let (session, capabilities) =
                    match spawn_project_session(executable, &cwd, &config_path) {
                        Ok((session, capabilities)) => (Some(session), capabilities),
                        Err(ProjectSessionSpawnError::Unavailable(reason)) => {
                            tracing::debug!(
                                reason = reason.as_str(),
                                "using standard tsgo editor-only session"
                            );
                            (None, Arc::new(Default::default()))
                        }
                        Err(ProjectSessionSpawnError::Failed(error)) => return Err(error),
                    };
                (session, capabilities, None)
            };
        let project_session_attached_to_editor = editor_lsp.is_some();
        Ok(Self {
            executable: executable.into(),
            cwd: cwd.clone(),
            session,
            capabilities,
            overlay_api_disabled: false,
            materialized_project_session: false,
            authored_workspace,
            logical_workspace_overlays: false,
            logical_api_reset_pending: false,
            project_root: project_root.to_path_buf(),
            explicit_project_config,
            materialized_project_preference: None,
            diagnostics: Default::default(),
            overlay_versions: Default::default(),
            document_texts: Default::default(),
            canon_file_cache: Default::default(),
            canon_batches: Default::default(),
            shared_payloads: Default::default(),
            session_document_uris: Default::default(),
            external_document_uris: Default::default(),
            overlay_storage,
            editor_lsp,
            editor_lsp_interrupt: Arc::new(Default::default()),
            shared_editor_transport_requested: shared_editor_transport,
            shared_editor_transport: project_session_attached_to_editor,
            project_session_attached_to_editor,
            original_diagnosing_session: None,
            editor_lsp_documents_dirty: true,
            editor_lsp_will_rename_supported: None,
            closed: false,
        })
    }

    pub(super) fn activate_materialized_project_session(&mut self) -> Result<(), String> {
        if self.materialized_project_session {
            return Ok(());
        }

        self.retire_original_diagnosing_session()?;

        link_canon_dependencies(&self.project_root, self.overlay_storage.root())?;
        let config_path = write_materialized_project_tsconfig(
            &self.project_root,
            self.overlay_storage.root(),
            self.explicit_project_config.as_deref(),
        )?;
        let documents: Vec<_> = self
            .document_texts
            .iter()
            .map(|(uri, content)| (uri.clone(), content.clone()))
            .collect();
        let mut mappings = Vec::with_capacity(documents.len());
        for (uri, content) in &documents {
            let document_uri = build_materialized_session_document_uri(
                uri,
                &self.project_root,
                self.overlay_storage.root(),
            )
            .ok_or_else(|| cstr!("Failed to derive materialized Corsa overlay path for {uri}"))?;
            materialize_session_document(
                uri,
                document_uri.as_str(),
                content,
                self.overlay_storage.root(),
            )?
            .ok_or_else(|| cstr!("Failed to materialize Corsa overlay document for {uri}"))?;
            let path = file_uri_to_path(document_uri.as_str())
                .ok_or_else(|| cstr!("Invalid materialized Corsa document URI {document_uri}"))?;
            let written = std::fs::read_to_string(&path).map_err(|error| {
                cstr!(
                    "Failed to read materialized Corsa document {}: {error}",
                    path.display()
                )
            })?;
            if written.as_str() != content.as_str() {
                return Err(cstr!(
                    "Materialized Corsa document did not preserve contents for {uri}"
                ));
            }
            mappings.push((uri.clone(), document_uri));
        }
        let source_policy = self.materialized_source_file_policy(&config_path)?;
        self.materialized_project_preference = preferred_materialized_document(
            mappings.iter().map(|(_, uri)| uri),
            self.overlay_storage.root(),
            source_policy,
        )
        .map(|uri| (config_path.clone(), uri));
        if self.has_project_session() {
            self.retire_project_session()?;
            let overlay_root = self.overlay_storage.root().to_path_buf();
            self.replace_project_transport(&config_path, &overlay_root)?;
        }
        self.session_document_uris.clear();
        self.external_document_uris.clear();
        for (uri, document_uri) in mappings {
            self.remember_session_document_uri(uri.as_str(), document_uri);
        }
        self.materialized_project_session = true;
        // The replacement transport and document names now belong to the
        // physical mirror. A retained logical flag would refresh that API
        // against the authored config on the next dependency edit.
        self.logical_workspace_overlays = false;
        self.logical_api_reset_pending = false;
        if self.explicit_project_config.is_some() {
            self.explicit_project_config = Some(config_path);
        }
        // An attached editor was opened against the exact new materialized
        // config above. Independent editor transports still respawn lazily.
        if self.project_session_attached_to_editor {
            Ok(())
        } else {
            self.retire_editor_lsp()
        }
    }

    pub(in crate::lsp_client) fn preferred_document_for_config(
        &self,
        config: &Path,
    ) -> Option<String> {
        self.materialized_project_preference
            .as_ref()
            .filter(|(selected, _)| selected == config)
            .map(|(_, uri)| uri.clone())
    }
}

fn selected_workspace_config(root: &Path, explicit: Option<&Path>) -> PathBuf {
    explicit
        .map(Path::to_path_buf)
        .unwrap_or_else(|| workspace_config_path(root))
}

#[cfg(test)]
mod tests {
    use super::{resolve_corsa_executable, selected_workspace_config};

    #[test]
    fn materialized_activation_retires_the_logical_revision_and_keeps_document_bytes() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        std::fs::write(root.join("tsconfig.json"), "{}").unwrap();
        let mut client = crate::lsp_client::CorsaProjectClient::empty_for_test(root.clone());
        client.logical_workspace_overlays = true;
        client.logical_api_reset_pending = true;
        let uri = crate::file_uri::path_to_file_uri(&root.join("App.vue.ts"));
        let source = "export const value = '雪😀';\n";
        client.document_texts.insert(uri.clone(), source.into());
        client.activate_materialized_project_session().unwrap();
        assert_eq!(
            (
                client.materialized_project_session,
                client.logical_workspace_overlays,
                client.logical_api_reset_pending
            ),
            (true, false, false),
        );
        let physical_uri = client.session_document_uri(&uri);
        assert_ne!(physical_uri, uri);
        let physical = crate::file_uri::file_uri_to_path(&physical_uri).unwrap();
        assert_eq!(std::fs::read_to_string(physical).unwrap(), source);
        assert!(!root.join("App.vue.ts").exists());
    }
    use std::fs;

    #[test]
    fn missing_explicit_runtime_is_an_error_before_transport_startup() {
        let root = tempfile::tempdir().unwrap();
        let missing = root.path().join("missing-native-runtime");
        let error = resolve_corsa_executable(
            Some("missing-native-runtime"),
            Some(root.path().to_str().unwrap()),
        )
        .unwrap_err();

        assert_eq!(
            error,
            vize_shared_lib::cstr!(
                "Configured Corsa executable does not exist: {} (from configuration)",
                missing.display()
            )
        );
    }

    #[test]
    fn explicit_generated_config_keeps_nested_authority_with_or_without_root_config() {
        let root = tempfile::tempdir().unwrap();
        let nested = root.path().join("playground/tsconfig.json");
        fs::create_dir(nested.parent().unwrap()).unwrap();
        fs::write(&nested, r#"{"compilerOptions":{"strict":true}}"#).unwrap();
        assert_eq!(
            selected_workspace_config(root.path(), Some(&nested)),
            nested
        );
        fs::write(
            root.path().join("tsconfig.json"),
            r#"{"compilerOptions":{"strict":false}}"#,
        )
        .unwrap();
        assert_eq!(
            selected_workspace_config(root.path(), Some(&nested)),
            nested
        );
    }

    #[test]
    fn omitted_config_preserves_root_tsconfig_and_jsconfig_precedence() {
        let root = tempfile::tempdir().unwrap();
        let tsconfig = root.path().join("tsconfig.json");
        let jsconfig = root.path().join("jsconfig.json");
        assert_eq!(selected_workspace_config(root.path(), None), tsconfig);
        fs::write(&jsconfig, "{}").unwrap();
        assert_eq!(selected_workspace_config(root.path(), None), jsconfig);
        fs::write(&tsconfig, "{}").unwrap();
        assert_eq!(selected_workspace_config(root.path(), None), tsconfig);
    }
}
