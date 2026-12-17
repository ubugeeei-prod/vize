//! Corsa bridge lifecycle (native TypeScript language features).
#![cfg(feature = "native")]

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use vize_canon::{CorsaBridge, CorsaBridgeConfig, CorsaBridgeError};

use super::ServerState;

mod initial_project;
use initial_project::InitialCanonicalSource;

type InitialBridge = (
    Arc<CorsaBridge>,
    Option<vize_canon::CorsaInitialVueDocument>,
);

impl ServerState {
    /// `extends` entries the admitted compiler configuration skipped.
    pub(crate) fn unresolved_tsconfig_extends(&self) -> Vec<vize_canon::UnresolvedExtends> {
        self.project_contexts
            .compiler_configuration
            .read()
            .as_ref()
            .map(|snapshot| snapshot.unresolved_extends().to_vec())
            .unwrap_or_default()
    }

    /// Typed page hints follow this owner's admitted compiler opt-in, not live disk.
    pub(crate) fn typed_router_typecheck_enabled(&self) -> bool {
        self.is_lsp_typecheck_enabled()
            && self
                .project_contexts
                .compiler_configuration
                .read()
                .as_ref()
                .is_some_and(|snapshot| snapshot.typed_router_enabled())
    }

    /// Try to claim the right to fire the "type checking unavailable"
    /// message. Returns true the first time it is called, false thereafter
    /// for the lifetime of the server. The caller is responsible for
    /// actually sending the message via the LSP client.
    pub fn claim_typecheck_unavailable_notice(&self) -> bool {
        !self
            .typecheck_unavailable_notified
            .swap(true, std::sync::atomic::Ordering::SeqCst)
    }

    /// Get or initialize the Corsa bridge.
    ///
    /// Returns `None` if Corsa is not available or failed to initialize.
    pub async fn get_corsa_bridge(&self) -> Option<Arc<CorsaBridge>> {
        self.get_corsa_bridge_with_initial_source(None)
            .await
            .map(|(bridge, _)| bridge)
    }

    async fn get_corsa_bridge_with_initial_source(
        &self,
        initial: Option<InitialCanonicalSource<'_>>,
    ) -> Option<InitialBridge> {
        if self.project_context_retired() || !self.is_lsp_typecheck_enabled() {
            tracing::info!(
                "Skipping Corsa bridge initialization because LSP typecheck is disabled"
            );
            return None;
        }

        // If already initialized successfully, return it
        let existing_bridge = { self.corsa_bridge.read().clone() };
        if let Some(bridge) = existing_bridge {
            if bridge.is_draining() && !bridge.is_initialized() {
                return None;
            }
            if bridge.is_initialized() && self.flush_corsa_disk_state_if_dirty(&bridge).await {
                return Some((bridge, None));
            }
            if bridge.is_initialized() {
                self.retire_corsa_bridge(&bridge);
            }
        }

        // If initialization already failed, don't retry
        if self.corsa_init_failed.load(Ordering::SeqCst) {
            return None;
        }

        let _guard = self.corsa_init_lock.lock().await;

        if self.project_context_retired() {
            return None;
        }

        // Another request may have completed initialization while we were waiting.
        let existing_bridge = { self.corsa_bridge.read().clone() };
        if let Some(bridge) = existing_bridge {
            if bridge.is_draining() && !bridge.is_initialized() {
                return None;
            }
            if bridge.is_initialized() && self.flush_corsa_disk_state_if_dirty(&bridge).await {
                return Some((bridge, None));
            }
            if bridge.is_initialized() {
                self.retire_corsa_bridge(&bridge);
            }
        }

        if self.corsa_init_failed.load(Ordering::SeqCst) {
            return None;
        }

        // A config/root/watch notification may run while spawn yields. Do not
        // publish its old session or poison the newer configuration on failure.
        let generation = self.corsa_environment_revision.load(Ordering::Acquire);
        // Get workspace root for Corsa configuration.
        let workspace_root = self.get_workspace_root();
        let (type_checker_config, request_timeout_ms, project) = self.native_checker_settings();
        let tsconfig_path = project.tsconfig().map(PathBuf::from);

        let config = CorsaBridgeConfig {
            corsa_path: type_checker_config.runtime_path().map(PathBuf::from),
            working_dir: workspace_root,
            tsconfig_path,
            timeout_ms: request_timeout_ms,
            ..Default::default()
        };
        let working_dir = config.working_dir.clone();
        let corsa_path = config.corsa_path.clone();
        let existing = { self.corsa_bridge.read().clone() };
        let bridge = existing.unwrap_or_else(|| {
            Arc::new(CorsaBridge::with_compiler_configuration(
                config,
                self.package_route_resolver.lock().clone(),
                self.project_contexts.compiler_configuration.read().clone(),
            ))
        });
        if self.corsa_disk_watcher_registered.load(Ordering::Acquire) {
            bridge.trust_watched_disk_inputs();
        } else if self.corsa_disk_sweep.load(Ordering::Acquire) {
            bridge.sweep_unwatched_disk_inputs();
        }
        // Keep a cancelled startup's worker/session owner. Until it drains,
        // later callers refuse rather than creating a second backend process.
        *self.corsa_bridge.write() = Some(Arc::clone(&bridge));

        // The bridge's worker-owned async reply yields while its synchronous
        // handshake drains, and enforces the configured deadline (#8012).
        let Some((spawned, initial_document)) = self
            .spawn_initial_corsa_bridge(&bridge, initial.as_ref(), generation)
            .await
        else {
            self.discard_corsa_startup(&bridge);
            return None;
        };
        if self.project_context_retired()
            || self.corsa_environment_changes.load(Ordering::Acquire) != 0
            || generation != self.corsa_environment_revision.load(Ordering::Acquire)
        {
            self.discard_corsa_startup(&bridge);
            tracing::debug!("discarding Corsa startup superseded by a project change");
            return None;
        }
        match spawned {
            Ok(()) => {
                tracing::info!("corsa bridge initialized successfully");
                if self.flush_corsa_disk_state_if_dirty(&bridge).await {
                    Some((bridge, initial_document))
                } else {
                    self.retire_corsa_bridge(&bridge);
                    None
                }
            }
            Err(CorsaBridgeError::Timeout) => {
                self.discard_corsa_startup(&bridge);
                let reason = vize_l0::cstr!(
                    "spawn timed out after {request_timeout_ms}ms (working_dir={working_dir:?}, corsa_path={corsa_path:?})"
                );
                tracing::warn!("corsa bridge {}", reason);
                self.record_corsa_init_failure(reason.as_str());
                None
            }
            Err(e) => {
                self.discard_corsa_startup(&bridge);
                let reason = vize_l0::cstr!(
                    "spawn failed: {e} (working_dir={working_dir:?}, corsa_path={corsa_path:?})"
                );
                tracing::warn!("corsa bridge {}", reason);
                self.record_corsa_init_failure(reason.as_str());
                None
            }
        }
    }

    /// Mark the reusable editor-side project view dirty without touching the
    /// backend from the file-operation notification itself.
    ///
    /// `workspace/didCreateFiles`, `didRenameFiles`, and watched declaration
    /// changes run on the same foreground LSP queue as ordinary requests. A
    /// direct Corsa call there can park `workspace/symbol` or completion behind
    /// a backend timeout even though those requests do not need the
    /// invalidation to answer. The next Corsa-using request flushes this bit
    /// instead.
    pub(crate) fn mark_corsa_disk_state_dirty(&self) {
        diagnosis_trace("dirty_mark", 1);
        self.invalidate_canonical_editor_paths();
        let _change = self.corsa_environment_change();
        let bridge = { self.corsa_bridge.read().clone() };
        if let Some(bridge) = bridge {
            bridge.mark_disk_project_state_dirty();
        }
    }

    /// The client cannot watch files; sweep captured disk inputs instead.
    pub(crate) fn sweep_unwatched_corsa_disk_inputs(&self) {
        self.corsa_disk_sweep.store(true, Ordering::Release);
        let bridge = { self.corsa_bridge.read().clone() };
        if let Some(bridge) = bridge
            && !self.corsa_disk_watcher_registered.load(Ordering::Acquire)
        {
            bridge.sweep_unwatched_disk_inputs();
        }
    }

    /// An editor document event: without a client watcher, the next Corsa
    /// preparation validates captured disk inputs before any sweep vouches.
    pub(crate) fn note_corsa_document_boundary(&self) {
        if !self.corsa_disk_sweep.load(Ordering::Acquire) {
            return;
        }
        let bridge = { self.corsa_bridge.read().clone() };
        if let Some(bridge) = bridge {
            bridge.note_editor_document_boundary();
        }
    }

    pub(crate) fn set_corsa_disk_watcher_registered(&self) {
        self.corsa_disk_watcher_registered
            .store(true, Ordering::Release);
        let bridge = { self.corsa_bridge.read().clone() };
        if let Some(bridge) = bridge {
            bridge.trust_watched_disk_inputs();
        }
    }

    async fn flush_corsa_disk_state_if_dirty(&self, bridge: &Arc<CorsaBridge>) -> bool {
        match bridge.flush_disk_project_state_if_dirty().await {
            Ok(()) => true,
            Err(error) => {
                tracing::warn!("failed to invalidate cached Corsa disk project state: {error}");
                false
            }
        }
    }

    /// Read the human-readable reason recorded the last time Corsa bridge
    /// initialization failed. Returns `None` if init has not failed.
    ///
    /// Used by handlers and tests to diagnose why the editor session fell
    /// back to the heuristic completion path (see #751).
    pub fn corsa_init_failure(&self) -> Option<Arc<str>> {
        self.corsa_init_failure_reason.read().clone()
    }

    pub(super) fn record_corsa_init_failure(&self, reason: &str) {
        *self.corsa_init_failure_reason.write() = Some(Arc::from(reason));
        self.corsa_init_failed.store(true, Ordering::SeqCst);
    }

    /// Inspect ownership without loading configuration, flushing sources or spawning.
    pub(crate) fn owns_corsa_bridge(&self, expected: &Arc<CorsaBridge>) -> bool {
        self.corsa_bridge
            .read()
            .as_ref()
            .is_some_and(|current| Arc::ptr_eq(current, expected))
    }

    /// Check if the Corsa bridge is available (without initializing).
    pub fn has_corsa_bridge(&self) -> bool {
        self.is_lsp_typecheck_enabled()
            && self
                .corsa_bridge
                .read()
                .as_ref()
                .is_some_and(|bridge| bridge.is_initialized())
    }

    /// A buffer moved to another admitted owner. Preserve this owner's backend
    /// for its remaining sources, but remove the moved overlay and union member.
    pub(super) fn retire_document_project_membership(&self, uri: &tower_lsp::lsp_types::Url) {
        let _change = self.corsa_environment_change();
        self.forget_closed_document(uri);
        self.remove_virtual_docs(uri);
        self.forget_workspace_vue_files(uri.as_str());
        self.batch_cache.invalidate();
        if let Ok(path) = uri.to_file_path()
            && let Some(bridge) = self.corsa_bridge.read().as_ref()
        {
            bridge.forget_cached_vue_virtual_documents(&[path]);
            diagnosis_trace("dirty_retire_membership", 1);
            if std::env::var_os("VIZE_TRACE_EDITOR_PREPARATION").is_some() {
                tracing::info!(target: "vize_editor_preparation", phase = "dirty_retire_uri", uri = %uri, event = "begin");
            }
            bridge.mark_disk_project_state_dirty();
        }
    }

    /// Forget deleted Vue graph members without discarding the warm backend.
    ///
    /// The following disk-state invalidation makes the next Corsa request
    /// synchronize the materialized deletion delta. Retiring the whole bridge
    /// here loses every still-open sibling overlay between a file event and
    /// that request, and also abandons the old private mirror before its worker
    /// can complete a clean shutdown.
    pub(crate) fn forget_deleted_corsa_vue_files(&self, deleted: &[PathBuf]) {
        let bridge = { self.corsa_bridge.read().clone() };
        if let Some(bridge) = bridge {
            bridge.forget_cached_vue_virtual_documents(deleted);
        }
    }

    /// Drop a Corsa bridge whose backend process died mid-session so the next
    /// [`Self::get_corsa_bridge`] call spawns a fresh session (#3240).
    ///
    /// Passing the failed bridge (rather than clearing unconditionally) makes
    /// concurrent retirement idempotent: only callers still holding the live
    /// handle clear the slot, so a bridge respawned by another task is never
    /// discarded because of a stale failure report. The one-shot
    /// `corsa_init_failed` latch is left untouched — it marks *spawn*
    /// failures, and a session that ran long enough to die proves spawning
    /// works.
    pub fn retire_corsa_bridge(&self, failed: &Arc<CorsaBridge>) {
        let retired = {
            let mut slot = self.corsa_bridge.write();
            let current = slot
                .as_ref()
                .is_some_and(|current| Arc::ptr_eq(current, failed));
            if current {
                let _change = self.corsa_environment_change();
                *slot = None;
                tracing::warn!(
                    "corsa bridge retired after a backend failure; a fresh session will be spawned on demand"
                );
            }
            current
        };
        if retired {
            failed.release_editor_projects();
        }
    }

    /// Configuration owns the cached process. Retire without waiting for IPC;
    /// worker keepalive lets an abandoned old session finish on its own lane.
    pub(super) fn retire_corsa_configuration(&self) {
        let previous = self.corsa_bridge.write().take();
        if let Some(bridge) = previous {
            bridge.stop_pending_startup();
            bridge.release_editor_projects();
        }
        self.corsa_init_failed.store(false, Ordering::SeqCst);
        *self.corsa_init_failure_reason.write() = None;
        self.typecheck_unavailable_notified
            .store(false, Ordering::SeqCst);
    }

    fn discard_corsa_startup(&self, pending: &Arc<CorsaBridge>) {
        let mut slot = self.corsa_bridge.write();
        if slot
            .as_ref()
            .is_some_and(|current| Arc::ptr_eq(current, pending))
        {
            *slot = None;
        }
    }
}

#[cfg(all(test, unix))]
mod tests;
#[cfg(test)]
mod typed_router_tests;

/// Diagnosis-only counter (never merged).
pub(crate) fn diagnosis_trace(name: &'static str, items: usize) {
    if std::env::var_os("VIZE_TRACE_EDITOR_PREPARATION").as_deref() == Some(std::ffi::OsStr::new("1")) {
        tracing::info!(target: "vize_editor_preparation", phase = name, id = 0u64, items, event = "begin");
        tracing::info!(target: "vize_editor_preparation", phase = name, id = 0u64, elapsed_ms = 0.0f64, completed = true, event = "end");
    }
}
