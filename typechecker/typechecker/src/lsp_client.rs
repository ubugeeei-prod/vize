//! Corsa project-session client backed by an adaptive stdio transport.
//!
//! The module path is still `lsp_client` for workspace compatibility, but the
//! implementation now talks directly to `corsa`'s `ProjectSession` APIs.
#![expect(clippy::disallowed_types, reason = "shared across threads")]

use corsa::api::{CapabilitiesResponse, ProjectSession};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use vize_shared_lib::{FxHashMap, String};

mod bootstrap;
mod canon_file_cache;
mod immutable_batch;
pub(crate) use immutable_batch::CorsaNativeDocumentBatch;
mod completion_order;
mod diagnostic_phase;
mod diagnostics;
pub(crate) use diagnostic_phase::PhasedDiagnostic;
mod diagnostics_api;
mod diagnostics_lsp;
mod editor_lsp;
pub(crate) use editor_lsp::EditorLspInterrupt;
#[cfg(test)]
pub(crate) use editor_lsp::logical_disk_control::run as native_logical_disk_control_for_test;
mod initial_diagnostics;
mod language_id;
mod lifecycle;
mod lifecycle_setup;
mod materialized_refresh;
pub(crate) mod paths;
mod physical_namespace;
mod queries;
mod retained_text;
#[cfg(test)]
mod retained_text_tests;
mod session;
mod session_paths;
mod session_storage;
mod shared_text;
mod tracked_documents;
pub use editor_lsp::snapshot_source;
mod utils;
mod virtual_overlay;
mod workspace_project;

pub(crate) const EXPLICIT_CONFIG_ATTACHMENT_UNSUPPORTED: &str =
    "Explicit editor configuration attachment is unsupported on this platform";

#[cfg(test)]
mod tests;

/// Thin adapter over `corsa`'s project-session APIs.
pub struct CorsaProjectClient {
    executable: String,
    cwd: PathBuf,
    /// Optional custom project-session transport. Standard tsgo builds expose
    /// the editor LSP without this API, so the client can run editor-only.
    session: Option<ProjectSession>,
    capabilities: Arc<CapabilitiesResponse>,
    overlay_api_disabled: bool,
    materialized_project_session: bool,
    /// Authored workspace overlays may use their original logical LSP names.
    authored_workspace: bool,
    /// This live revision has no owning API overlay; semantic requests use LSP.
    logical_workspace_overlays: bool,
    /// A newer logical revision has no accepted current API head; an empty
    /// logical view requires the existing readonly owner reset.
    logical_api_reset_pending: bool,
    project_root: PathBuf,
    /// Explicit Batch configuration, retained across editor fallback/retries.
    explicit_project_config: Option<PathBuf>,
    /// Exact mapped member and config retained across materialized refreshes.
    materialized_project_preference: Option<(PathBuf, String)>,
    /// Cached diagnostics keyed by document URI.
    pub(crate) diagnostics: FxHashMap<String, Vec<PhasedDiagnostic>>,
    /// Per-document overlay versions so Corsa can keep snapshots ordered.
    overlay_versions: FxHashMap<String, i32>,
    /// Current in-memory contents for virtual overlays and offset mapping.
    document_texts: tracked_documents::TrackedDocumentTexts,
    canon_file_cache: canon_file_cache::CanonFileCache,
    canon_batches: immutable_batch::CanonBatchCache,
    /// Payloads of the immutable batch being opened, shared by retained texts.
    shared_payloads: retained_text::SharedPayloads,
    /// Mapping from caller-facing URIs to the session-local URIs Corsa sees.
    session_document_uris: FxHashMap<String, String>,
    /// Reverse mapping used to translate API responses back to caller-facing URIs.
    external_document_uris: FxHashMap<String, String>,
    /// Private materialization storage, dropped after native owners retire.
    overlay_storage: Arc<session_storage::SessionStorage>,
    /// Lazily spawned `--lsp --stdio` session answering editor requests the
    /// project-session API rejects as unsupported (corsa-bind#409), and the
    /// standard-tsgo diagnostics path when no project-session API exists.
    editor_lsp: Option<editor_lsp::EditorLspSession>,
    /// Out-of-band close handle scoped to the bridge that owns this client.
    editor_lsp_interrupt: Arc<editor_lsp::EditorLspInterrupt>,
    /// Requested by this editor owner even when its initial config has no members.
    /// Retried only at an existing project replacement, never per diagnostic.
    shared_editor_transport_requested: bool,
    /// Whether the active transport supports shared editor recovery.
    shared_editor_transport: bool,
    project_session_attached_to_editor: bool,
    /// Independent authored diagnostics never share a live virtual overlay.
    original_diagnosing_session: Option<editor_lsp::OriginalDiagnosingSession>,
    /// Whether the reusable editor LSP needs the latest virtual project mirror.
    editor_lsp_documents_dirty: bool,
    /// Runtime support for `workspace/willRenameFiles`, probed through the
    /// reusable editor LSP because the project-session API has no equivalent.
    editor_lsp_will_rename_supported: Option<bool>,
    closed: bool,
}

#[cfg(test)]
impl CorsaProjectClient {
    pub(crate) fn overlay_root_for_test(&self) -> &std::path::Path {
        self.overlay_storage.root()
    }

    pub(crate) fn replace_overlay_storage_for_test(&mut self) -> PathBuf {
        let previous = self.overlay_storage.root().to_path_buf();
        self.overlay_storage =
            Arc::new(session_storage::SessionStorage::new(&self.project_root).unwrap());
        previous
    }

    pub(crate) fn project_session_for_test(&mut self) -> &mut Option<ProjectSession> {
        &mut self.session
    }

    pub(crate) fn refresh_materialized_for_test(
        &mut self,
        config: PathBuf,
        member: String,
    ) -> Result<(), String> {
        self.materialized_project_session = true;
        self.materialized_project_preference = Some((config, member));
        self.refresh_materialized_overlay_snapshot(None)
    }

    pub(crate) fn empty_for_test(project_root: PathBuf) -> Self {
        Self {
            executable: String::new(""),
            cwd: project_root.clone(),
            session: None,
            capabilities: Arc::new(Default::default()),
            overlay_api_disabled: false,
            materialized_project_session: false,
            authored_workspace: false,
            logical_workspace_overlays: false,
            logical_api_reset_pending: false,
            overlay_storage: Arc::new(session_storage::SessionStorage::new(&project_root).unwrap()),
            project_root,
            explicit_project_config: None,
            materialized_project_preference: None,
            diagnostics: Default::default(),
            overlay_versions: Default::default(),
            document_texts: Default::default(),
            canon_file_cache: Default::default(),
            canon_batches: Default::default(),
            shared_payloads: Default::default(),
            session_document_uris: Default::default(),
            external_document_uris: Default::default(),
            editor_lsp: None,
            editor_lsp_interrupt: Arc::new(Default::default()),
            shared_editor_transport_requested: false,
            shared_editor_transport: false,
            project_session_attached_to_editor: false,
            original_diagnosing_session: None,
            editor_lsp_documents_dirty: true,
            editor_lsp_will_rename_supported: None,
            closed: false,
        }
    }
}

/// Legacy name kept for callers that still import `CorsaLspClient`.
pub type CorsaLspClient = CorsaProjectClient;

/// LSP Diagnostic
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LspDiagnostic {
    pub range: LspRange,
    pub severity: Option<i32>,
    pub code: Option<Value>,
    pub source: Option<String>,
    pub message: String,
}

/// LSP Range
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LspRange {
    pub start: LspPosition,
    pub end: LspPosition,
}

/// LSP Position
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LspPosition {
    pub line: u32,
    pub character: u32,
}

pub(crate) use initial_diagnostics::InitialDiagnosticsRead;

pub(crate) struct DiagnosticFetch {
    pub(crate) diagnostics: Vec<PhasedDiagnostic>,
    pub(crate) used_cache: bool,
}

/// Return whether an LSP request failed because its reusable transport became
/// unusable rather than because the request itself was invalid.
///
/// The transport crates currently expose these failures as formatted strings,
/// so this classifier is deliberately narrow. Callers may rebuild a session
/// once for these cases; semantic and configuration errors must propagate.
fn lsp_transport_error_is_transient(error: &str) -> bool {
    // Retired callers retain native/cleanup error text without authorizing retry.
    if error.contains(crate::corsa_bridge::native_operation::INCOMPLETE) {
        return false;
    }
    error.contains("protocol error: EOF")
        || error.contains("EOF while parsing")
        || error.contains("process is closed: jsonrpc reader")
        || error.contains("Broken pipe")
        || error.contains("broken pipe")
}

#[cfg(feature = "ambient-project-declarations")]
pub use diagnostics::AmbientDiagnosticSnapshot;
