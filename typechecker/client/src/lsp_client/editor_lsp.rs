//! Reusable project editor state over Corsa's `--lsp --stdio` transport.
//!
//! The project-session API exposes diagnostics but rejects `hover` (and the
//! other editor requests) as `CorsaError::Unsupported` on every pinned runtime
//! — see ubugeeei-prod/corsa-bind#409. The very same runtime does advertise
//! `hoverProvider` over its LSP transport, so editor features route through a
//! lazily spawned session that mirrors the virtual documents in. Standard tsgo
//! diagnostics use the same session so semantic requests share one project
//! identity and one overlay generation.
//! The session is lazy on purpose: typecheck-only runs never pay for the extra
//! process, and a session that has answered one hover is reused later.

use super::{
    CorsaProjectClient, diagnostics_lsp::initialize_lsp_client,
    language_id::for_uri as language_id_for_uri,
};
use crate::lsp_client::shared_text::{DocumentTexts, RetainedText};
use corsa::runtime::block_on;
use corsa_lsp::{LspClient, LspSpawnConfig};
use lsp_types::notification::{DidChangeTextDocument, DidOpenTextDocument};
use lsp_types::{
    DidChangeTextDocumentParams, DidOpenTextDocumentParams, DocumentDiagnosticReportResult,
    TextDocumentContentChangeEvent, TextDocumentItem, Uri, VersionedTextDocumentIdentifier,
};
use serde_json::Value;
use std::{
    path::Path,
    str::FromStr,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
};
use vize_shared_lib::{FxHashMap, FxHashSet, String, cstr};
mod attached_snapshot;
#[cfg(any(test, feature = "test-support"))]
mod batch_test_receipt;
mod call_hierarchy;
mod client;
mod code_actions;
mod completion_resolve;
mod component_types;
pub(super) mod configured_project;
mod declaration;
mod file_rename;
mod implementation;
mod inlay_hint;
mod interrupt;
#[cfg(test)]
pub(crate) mod logical_disk_control;
mod materialized;
mod native_shutdown;
mod native_vue;
mod original_program;
mod project_configuration;
mod project_identity;
mod readiness;
mod requests;
mod responder;
mod retry;
pub mod snapshot_source;
mod synchronize;
#[cfg(all(unix, any(test, feature = "test-support")))]
mod test_peer;
#[cfg(test)]
mod tests;
mod type_definition;
#[cfg(all(test, unix))]
mod watch_settle_tests;
pub use interrupt::EditorLspInterrupt;
pub(super) use original_program::OriginalDiagnosingSession;
use requests::{
    RawDefinitionRequest, RawHoverRequest, RawPrepareRenameRequest, RawReferencesRequest,
    RawRenameRequest, RawSignatureHelpRequest, RawWillRenameFilesRequest,
    signature_help_request_params, will_rename_files_request_params,
};
use responder::{Inbound, spawn_responder};
/// A reusable `--lsp --stdio` session for standard diagnostics and editor
/// requests.
pub(super) struct EditorLspSession {
    client: LspClient,
    stop: Arc<AtomicBool>,
    responder: Option<std::thread::JoinHandle<()>>,
    /// Server-initiated events, including the log of background watch work.
    inbound: Arc<Inbound>,
    configured_api: Option<project_configuration::DiagnosingApi>,
    closed: bool,
    /// Only a full known native image and its actual initialize contract may
    /// use acknowledged Shutdown followed by EOF instead of an Exit race.
    shutdown_to_eof: bool,
    /// TypeScript 7.1.0-beta has a separately qualified create/update/release sequence.
    legacy_derived_snapshots: bool,
    /// Last text mirrored into the server, keyed by session document URI.
    documents: DocumentTexts,
    /// Exact project files read directly from the materialized workspace.
    ///
    /// These identities participate in the same request view as open
    /// overlays, but do not need a `didOpen` copy of bytes already owned by
    /// the private on-disk project.
    disk_documents: DocumentTexts,
    /// Whether exact on-disk project files should stay closed in the editor.
    prefer_disk_documents: bool,
    /// Protocol version of each open document. The text lives only in
    /// `documents`; notifications are written from it directly.
    versions: FxHashMap<String, i32>,
    /// Exact source owner and delivered revision for mutation-owned deltas.
    tracked_documents: Option<super::tracked_documents::DocumentCheckpoint>,
    issued_completions: completion_resolve::IssuedCompletions,
    /// Latest notification generation written to this transport.
    document_generation: u64,
    /// Generation acknowledged by a response-backed semantic request.
    ready_generation: Option<u64>,
    /// Documents opened or changed since the acknowledged generation.
    dirty_documents: FxHashSet<String>,
    /// A close cannot be diagnosed directly, so the next query must act as
    /// the response-backed barrier for that topology change.
    query_barrier_required: bool,
    /// Overlay notifications written since the last response-backed barrier.
    /// This spans synchronization calls because workspace discovery can add
    /// one document per call faster than the bounded transport drains them.
    unacknowledged_notifications: usize,
}

impl EditorLspSession {
    fn spawn(executable: &str, cwd: &Path, project_root: &Path) -> Result<Self, String> {
        let client = block_on(LspClient::spawn(
            LspSpawnConfig::new(executable).with_cwd(cwd.to_path_buf()),
        ))
        .map_err(|error| cstr!("Failed to start Corsa editor LSP session: {error}"))?;
        let stop = Arc::new(AtomicBool::new(false));
        let inbound = Arc::new(Inbound::new(client.clone()));
        let responder = spawn_responder(inbound.clone(), stop.clone());

        let initialized = match initialize_lsp_client(&client, project_root) {
            Ok(initialized) => initialized,
            Err(error) => {
                stop.store(true, Ordering::Relaxed);
                let _ = block_on(client.close());
                let _ = responder.join();
                return Err(error);
            }
        };
        let shutdown_to_eof = native_shutdown::eof_capability(Path::new(executable), &initialized);
        crate::session_cache::note_typescript_project_init();

        Ok(Self {
            client,
            stop,
            responder: Some(responder),
            inbound,
            configured_api: None,
            closed: false,
            shutdown_to_eof,
            legacy_derived_snapshots: initialized
                .pointer("/serverInfo/version")
                .and_then(|v| v.as_str())
                == Some("7.1.0-beta"),
            documents: Default::default(),
            disk_documents: Default::default(),
            prefer_disk_documents: false,
            versions: Default::default(),
            tracked_documents: None,
            issued_completions: Default::default(),
            document_generation: 0,
            ready_generation: None,
            dirty_documents: Default::default(),
            query_barrier_required: false,
            unacknowledged_notifications: 0,
        })
    }

    /// Mirror `text` into the server, opening the document on first sight.
    fn mirror(&mut self, document_uri: &str, text: impl Into<RetainedText>) -> Result<Uri, String> {
        let text: RetainedText = text.into();
        let uri = Uri::from_str(document_uri)
            .map_err(|error| cstr!("Invalid LSP document URI {document_uri}: {error}"))?;
        match self.documents.get(document_uri) {
            Some(previous) if *previous == text => return Ok(uri),
            Some(_) => {
                self.tracked_documents = None;
                let version = self
                    .versions
                    .get(document_uri)
                    .map_or(1, |version| version.saturating_add(1));
                self.client
                    .notify::<DidChangeTextDocument>(DidChangeTextDocumentParams {
                        text_document: VersionedTextDocumentIdentifier::new(uri.clone(), version),
                        content_changes: vec![TextDocumentContentChangeEvent {
                            range: None,
                            range_length: None,
                            text: text.as_str().into(),
                        }],
                    })
                    .map_err(|error| {
                        cstr!("Failed to update editor LSP overlay for {document_uri}: {error}")
                    })?;
                self.versions.insert(document_uri.into(), version);
            }
            None => {
                self.tracked_documents = None;
                self.client
                    .notify::<DidOpenTextDocument>(DidOpenTextDocumentParams {
                        text_document: TextDocumentItem::new(
                            uri.clone(),
                            language_id_for_uri(document_uri).into(),
                            1,
                            text.as_str().into(),
                        ),
                    })
                    .map_err(|error| {
                        cstr!("Failed to open editor LSP overlay for {document_uri}: {error}")
                    })?;
                self.versions.insert(document_uri.into(), 1);
            }
        }
        self.documents.insert(document_uri.into(), text);
        self.dirty_documents.insert(document_uri.into());
        self.advance_document_generation();
        Ok(uri)
    }

    fn hover(
        &mut self,
        document_uri: &str,
        line: u32,
        character: u32,
    ) -> Result<Option<Value>, String> {
        let uri = self.ready_document_uri(document_uri)?;
        block_on(self.client.request::<RawHoverRequest>(serde_json::json!({
            "textDocument": { "uri": uri },
            "position": { "line": line, "character": character },
        })))
        .map_err(|error| cstr!("Failed to request editor LSP hover: {error}"))
    }

    fn definition(
        &mut self,
        document_uri: &str,
        line: u32,
        character: u32,
    ) -> Result<Option<Value>, String> {
        let uri = self.ready_document_uri(document_uri)?;
        block_on(
            self.client
                .request::<RawDefinitionRequest>(serde_json::json!({
                    "textDocument": { "uri": uri },
                    "position": { "line": line, "character": character },
                })),
        )
        .map_err(|error| cstr!("Failed to request editor LSP definition: {error}"))
    }

    fn references(
        &mut self,
        document_uri: &str,
        line: u32,
        character: u32,
        include_declaration: bool,
    ) -> Result<Option<Value>, String> {
        let uri = self.ready_document_uri(document_uri)?;
        block_on(
            self.client
                .request::<RawReferencesRequest>(serde_json::json!({
                    "textDocument": { "uri": uri },
                    "position": { "line": line, "character": character },
                    "context": { "includeDeclaration": include_declaration },
                })),
        )
        .map_err(|error| cstr!("Failed to request editor LSP references: {error}"))
    }

    fn prepare_rename(
        &mut self,
        document_uri: &str,
        line: u32,
        character: u32,
    ) -> Result<Option<Value>, String> {
        let uri = self.ready_document_uri(document_uri)?;
        block_on(
            self.client
                .request::<RawPrepareRenameRequest>(serde_json::json!({
                    "textDocument": { "uri": uri },
                    "position": { "line": line, "character": character },
                })),
        )
        .map_err(|error| cstr!("Failed to request editor LSP prepare rename: {error}"))
    }

    fn rename(
        &mut self,
        document_uri: &str,
        line: u32,
        character: u32,
        new_name: &str,
    ) -> Result<Option<Value>, String> {
        let uri = self.ready_document_uri(document_uri)?;
        block_on(self.client.request::<RawRenameRequest>(serde_json::json!({
            "textDocument": { "uri": uri },
            "position": { "line": line, "character": character },
            "newName": new_name,
        })))
        .map_err(|error| cstr!("Failed to request editor LSP rename: {error}"))
    }

    fn signature_help(
        &mut self,
        document_uri: &str,
        line: u32,
        character: u32,
        context: Option<Value>,
    ) -> Result<Option<Value>, String> {
        let uri = self.ready_document_uri(document_uri)?;
        block_on(
            self.client
                .request::<RawSignatureHelpRequest>(signature_help_request_params(
                    &uri, line, character, context,
                )),
        )
        .map_err(|error| cstr!("Failed to request editor LSP signature help: {error}"))
    }

    fn diagnostics(
        &mut self,
        document_uri: &str,
    ) -> Result<DocumentDiagnosticReportResult, String> {
        let uri = self.ready_document_uri(document_uri)?;
        super::diagnostics_lsp::request_lsp_document_diagnostics(&self.client, &uri).map_err(
            |error| cstr!("Failed to request editor LSP diagnostics for {document_uri}: {error}"),
        )
    }

    fn will_rename_files(&mut self, renames: &[(&str, &str)]) -> Result<Option<Value>, String> {
        self.ready_workspace_request()?;
        block_on(
            self.client
                .request::<RawWillRenameFilesRequest>(will_rename_files_request_params(renames)),
        )
        .map_err(|error| cstr!("Failed to request editor LSP workspace/willRenameFiles: {error}"))
    }

    /// Complete the authenticated native or standard foreign LSP lifecycle
    /// before closing and reaping the owned process. The responder remains alive
    /// until `shutdown` returns so server-initiated requests cannot deadlock the
    /// final response.
    fn shutdown(&mut self) -> Result<(), String> {
        if self.closed {
            return Ok(());
        }

        let mut first_error = None;
        // tsgo's shutdown does not wait for background snapshot work. Let every
        // adopted snapshot finish registering its watches before the close.
        self.inbound.settle(responder::WATCH_SETTLE_TIMEOUT);
        if let Err(error) = block_on(native_shutdown::close(&self.client, self.shutdown_to_eof)) {
            first_error = Some(cstr!(
                "Failed to gracefully close editor LSP process: {error}"
            ));
        }
        self.finish_close(first_error)
    }

    /// Tear down the editor process without waiting for a protocol shutdown
    /// response. Workspace file events use this path when the reusable editor
    /// project view has to be discarded before the next semantic request; a
    /// stuck old server must not block the foreground LSP notification queue.
    fn discard(&mut self) -> Result<(), String> {
        if self.closed {
            return Ok(());
        }

        let mut first_error = None;
        if let Err(error) = block_on(self.client.close()) {
            first_error = Some(cstr!("Failed to close editor LSP process: {error}"));
        }
        self.finish_close(first_error)
    }

    fn finish_close(&mut self, mut first_error: Option<String>) -> Result<(), String> {
        // The owning process is already reaped: its socket peer must close
        // before the SDK joins the attached full-duplex reader.
        if let Some(api) = self.configured_api.take()
            && let Err(error) = api.close_attachment()
            && first_error.is_none()
        {
            first_error = Some(configured_project::configuration_error(error));
        }
        self.stop.store(true, Ordering::Relaxed);
        if let Some(responder) = self.responder.take()
            && responder.join().is_err()
            && first_error.is_none()
        {
            first_error = Some(cstr!("Editor LSP responder panicked during shutdown"));
        }
        self.closed = true;
        self.issued_completions.invalidate();

        match first_error {
            Some(error) => Err(error),
            None => Ok(()),
        }
    }
}

impl Drop for EditorLspSession {
    fn drop(&mut self) {
        let _ = self.shutdown();
    }
}
