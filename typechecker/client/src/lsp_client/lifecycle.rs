use super::{
    CorsaProjectClient,
    bootstrap::resolve_corsa_executable,
    language_id::for_uri as language_id_for_uri,
    lifecycle_setup::{write_shared_helper_decls, write_temp_tsconfig, write_vue_module_stubs},
    session::{materialize_session_document, uri_document_identifier},
    session_paths::build_session_document_uri,
    virtual_overlay,
};
use corsa::{
    CorsaError,
    api::{FileChangeSummary, FileChanges, OverlayChanges, OverlayUpdate},
    runtime::block_on,
};
use std::{path::PathBuf, sync::Arc};
use vize_shared_lib::{String, cstr};

use crate::file_uri::path_to_file_uri;

mod workspace;

impl CorsaProjectClient {
    /// Start a Corsa project session rooted at an isolated scratch workspace.
    pub fn new(corsa_path: Option<&str>, working_dir: Option<&str>) -> Result<Self, String> {
        Self::new_with_transport(corsa_path, working_dir, false)
    }

    pub fn new_for_editor(
        corsa_path: Option<&str>,
        working_dir: Option<&str>,
    ) -> Result<Self, String> {
        Self::new_with_transport(corsa_path, working_dir, true)
    }

    fn new_with_transport(
        corsa_path: Option<&str>,
        working_dir: Option<&str>,
        shared_editor_transport: bool,
    ) -> Result<Self, String> {
        let executable = resolve_corsa_executable(corsa_path, working_dir)?;

        let project_root = working_dir
            .map(PathBuf::from)
            .or_else(|| std::env::current_dir().ok())
            .and_then(|path| path.canonicalize().ok());

        let authored = project_root
            .as_deref()
            .ok_or_else(|| cstr!("Failed to resolve Corsa working directory"))?;
        let storage = Arc::new(super::session_storage::SessionStorage::new(authored)?);
        // The scratch project and any materialized fallback share one owner.
        // Keeping their roots distinct preserves the existing URI mapping.
        let temp_dir_path = storage.create_scratch_root()?;

        write_vue_module_stubs(&temp_dir_path)?;
        write_shared_helper_decls(&temp_dir_path)?;
        write_temp_tsconfig(&temp_dir_path)?;

        let temp_root = Some(temp_dir_path.clone());
        if shared_editor_transport {
            Self::spawn_initialized_client_with_transport(
                executable.as_str(),
                temp_dir_path,
                temp_root,
                Some(storage),
                None,
                true,
            )
        } else {
            Self::spawn_initialized_client(
                executable.as_str(),
                temp_dir_path,
                temp_root,
                Some(storage),
            )
        }
    }

    /// Shutdown the project session.
    pub fn shutdown(&mut self) -> Result<(), String> {
        if self.closed {
            return Ok(());
        }

        let authored_result = self.retire_original_diagnosing_session();
        let project_result = self.retire_project_session();
        let editor_result = self.retire_editor_lsp();
        self.document_texts.clear();
        self.canon_file_cache.clear();
        self.canon_batches.clear();
        self.diagnostics.clear();
        self.overlay_versions.clear();
        self.closed = true;
        let result = authored_result.and(project_result).and(editor_result);
        self.overlay_storage.observe_retirement(&result);
        result
    }

    /// Reap the API owner before another project transport can be spawned.
    /// The editor transport is independent and may remain alive during a
    /// topology reload; retaining both old and new API owners would add a
    /// third native child to the running LSP server (#3952).
    pub(super) fn retire_project_session(&mut self) -> Result<(), String> {
        if self.project_session_attached_to_editor {
            return self.retire_shared_editor_transport(false);
        }
        let result = self.session.take().map_or(Ok(()), |session| {
            let client = session.client().clone();
            // Retire the session's snapshot before close flushes its release queue.
            drop(session);
            block_on(client.close())
                .map_err(|error| cstr!("Failed to close Corsa project session: {error}"))
        });
        self.overlay_storage.observe_retirement(&result);
        result
    }

    /// Open a virtual document.
    pub fn did_open(&mut self, uri: &str, content: &str) -> Result<(), String> {
        self.did_open_fast(uri, content)
    }

    /// Open or replace a virtual document overlay.
    pub fn did_open_fast(&mut self, uri: &str, content: &str) -> Result<(), String> {
        self.clear_document_state(uri);
        self.sync_overlay_document(uri, content)
    }

    /// Open many virtual document overlays with a single snapshot refresh when possible.
    pub fn did_open_batch_fast(&mut self, documents: &[(&str, &str)]) -> Result<(), String> {
        if documents.is_empty() {
            return Ok(());
        }

        if self.logical_workspace_overlays {
            for (uri, content) in documents {
                self.clear_document_state(uri);
                let _ = self.retain_document_text(uri, content);
            }
            return self.retain_logical_workspace_revision();
        }

        if !self.has_project_session() {
            let phase = vize_corsa::preparation_trace::Phase::start(
                "native_batch_without_api",
                documents.len(),
            );
            for (uri, content) in documents {
                self.clear_document_state(uri);
                if self.materialized_project_session {
                    self.sync_overlay_document(uri, content)?;
                } else {
                    let previous = self.retain_document_text(uri, content);
                    if previous.changed() {
                        self.editor_lsp_documents_dirty = true;
                    }
                }
            }
            self.try_logical_workspace_overlays()?;
            phase.finish();
            return Ok(());
        }

        let overlay_supported = self.supports_overlay_api();
        let requires_materialization = documents.iter().any(|(uri, _)| {
            build_session_document_uri(
                uri,
                &self.project_root,
                self.overlay_storage.root(),
                overlay_supported,
            ) != *uri
        });
        if self.materialized_project_session || !overlay_supported || requires_materialization {
            return self.synchronize_materialized_project_documents(documents);
        }

        let mut summary = FileChangeSummary::default();
        let mut overlay_upserts = Vec::new();
        let mut changed = false;
        let phase = vize_corsa::preparation_trace::Phase::start(
            "native_batch_api_overlays",
            documents.len(),
        );
        for (uri, content) in documents {
            self.clear_document_state(uri);
            let previous = self.retain_document_text(uri, content);

            let document_uri = self.session_document_uri(uri);
            if !previous.changed() {
                continue;
            }
            self.editor_lsp_documents_dirty = true;
            changed = true;
            merge_materialized_file_changes(
                &mut summary,
                materialize_session_document(
                    uri,
                    document_uri.as_str(),
                    content,
                    self.overlay_storage.root(),
                )?
                .or_else(|| {
                    virtual_overlay::upsert_file_changes(
                        uri,
                        document_uri.as_str(),
                        &self.project_root,
                        previous.was_present(),
                    )
                }),
            );
            if document_uri == *uri {
                let version = self
                    .overlay_versions
                    .get(*uri)
                    .copied()
                    .unwrap_or(0)
                    .saturating_add(1);
                self.overlay_versions.insert((*uri).into(), version);
                overlay_upserts.push(OverlayUpdate {
                    document: uri_document_identifier(document_uri.as_str()),
                    text: (*content).into(),
                    version: Some(version),
                    language_id: Some(language_id_for_uri(document_uri.as_str()).into()),
                });
            }
        }
        phase.finish();

        if !changed {
            return Ok(());
        }

        let file_changes = if summary.changed.is_empty()
            && summary.created.is_empty()
            && summary.deleted.is_empty()
        {
            None
        } else {
            Some(FileChanges::Summary(summary))
        };

        if overlay_upserts.is_empty() {
            return block_on(self.project_session_mut()?.refresh(file_changes))
                .map_err(|error| cstr!("Failed to refresh Corsa snapshot: {error}"));
        }

        match block_on(self.project_session_mut()?.refresh_with_overlay_changes(
            file_changes,
            Some(OverlayChanges {
                upsert: overlay_upserts,
                delete: Vec::new(),
            }),
        )) {
            Ok(()) => Ok(()),
            Err(CorsaError::Unsupported(_)) => {
                self.overlay_api_disabled = true;
                for (uri, _) in documents {
                    self.document_texts.remove(uri);
                    self.overlay_versions.remove(*uri);
                }
                self.synchronize_materialized_project_documents(documents)
            }
            Err(error) => Err(cstr!("Failed to refresh Corsa snapshot: {error}")),
        }
    }

    /// Update an already-open virtual document overlay.
    pub fn did_change(&mut self, uri: &str, content: &str) -> Result<(), String> {
        self.clear_document_state(uri);
        self.sync_overlay_document(uri, content)
    }

    /// Close a virtual document overlay.
    pub fn did_close(&mut self, uri: &str) -> Result<(), String> {
        self.delete_overlay_document(uri)?;
        self.clear_document_state(uri);
        Ok(())
    }

    /// Remove every virtual TypeScript overlay derived from deleted Vue SFCs.
    ///
    /// A Vue dependency may project to JavaScript or TypeScript (the
    /// latter uses a `.vue.ts` compatibility shim). Keeping either overlay
    /// alive after the source disappears makes module resolution and
    /// diagnostics falsely treat the deleted component as present.
    pub fn forget_vue_virtual_documents(&mut self, source_paths: &[PathBuf]) -> Result<(), String> {
        for uri in vue_virtual_document_uris(source_paths) {
            if self.document_texts.contains_key(uri.as_str()) {
                self.did_close(uri.as_str())?;
            }
        }
        self.clear_diagnostics_cache();
        Ok(())
    }

    /// Drop the on-disk project view cached by the reusable editor LSP session.
    ///
    /// The session outlives a single request, so its runtime keeps the file
    /// contents and the file-existence view it read while building its program.
    /// Workspace file events change that view without touching any mirrored
    /// virtual document, so the next semantic request has to run against a
    /// freshly spawned session to see the current workspace.
    pub fn invalidate_disk_project_state(&mut self) -> Result<(), String> {
        self.clear_diagnostics_cache();
        self.discard_editor_lsp()
    }

    pub fn diagnostics_cache_len(&self) -> usize {
        self.diagnostics.len()
    }

    pub fn clear_diagnostics_cache(&mut self) {
        self.diagnostics.clear();
    }

    /// Compatibility no-op for older call sites that expected publishDiagnostics.
    pub fn wait_for_diagnostics(&mut self, _expected_documents: usize) {}

    pub(super) fn clear_document_state(&mut self, uri: &str) {
        self.diagnostics.remove(uri);
    }
}

fn vue_virtual_document_uris(source_paths: &[PathBuf]) -> Vec<String> {
    let mut uris = source_paths
        .iter()
        .filter(|path| path.extension().is_some_and(|extension| extension == "vue"))
        .filter_map(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .map(|name| (path, name))
        })
        .flat_map(|(path, name)| {
            ["ts", "tsx", "js", "jsx"]
                .into_iter()
                .filter_map(move |extension| {
                    let virtual_path = path.with_file_name(cstr!("{name}.{extension}"));
                    // A real JavaScript sibling prevents JS projection in the first place.
                    // Never discard that sibling's authored overlay when the SFC is removed.
                    if matches!(extension, "js" | "jsx") && virtual_path.is_file() {
                        return None;
                    }
                    Some(path_to_file_uri(&virtual_path))
                })
        })
        .collect::<Vec<_>>();
    uris.sort();
    uris.dedup();
    uris
}

impl Drop for CorsaProjectClient {
    fn drop(&mut self) {
        let _ = self.shutdown();
    }
}

fn merge_materialized_file_changes(
    summary: &mut FileChangeSummary,
    file_changes: Option<FileChanges>,
) {
    let Some(FileChanges::Summary(file_changes)) = file_changes else {
        return;
    };

    summary.changed.extend(file_changes.changed);
    summary.created.extend(file_changes.created);
    summary.deleted.extend(file_changes.deleted);
}

#[cfg(test)]
mod tests;
