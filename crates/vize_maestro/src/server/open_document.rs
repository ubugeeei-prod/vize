//! Document lifecycle and initial diagnostic scheduling.

use tower_lsp::lsp_types::{DidCloseTextDocumentParams, DidOpenTextDocumentParams};

use super::{
    MaestroServer,
    document_readiness::{self, NotificationOwner},
};

impl MaestroServer {
    pub(super) async fn open_document(&self, params: DidOpenTextDocumentParams) {
        let uri = params.text_document.uri;
        let content = params.text_document.text;
        let version = params.text_document.version;
        let language_id = params.text_document.language_id;
        let preparation = self.document_readiness.notification();

        self.state
            .documents
            .open(uri.clone(), content, version, language_id);
        if let Some(preparation) = &preparation {
            preparation.accepted();
        }
        let project = self.for_document(&uri).await;
        #[cfg(feature = "native")]
        project.state.note_corsa_document_boundary();
        project
            .finish_open_document(uri, version, preparation)
            .await;
    }

    async fn finish_open_document(
        &self,
        uri: tower_lsp::lsp_types::Url,
        version: i32,
        preparation: NotificationOwner,
    ) {
        if self.state.documents.version(&uri) != Some(version) {
            return;
        }
        let Some(content) = self.state.documents.text_snapshot(&uri) else {
            return;
        };
        #[cfg(feature = "experimental-source-navigation")]
        self.notify_native_navigation(&uri);
        #[cfg(all(
            feature = "retained-program",
            not(feature = "experimental-source-navigation")
        ))]
        self.notify_retained_navigation(&uri);
        #[cfg(all(test, feature = "native"))]
        super::document_readiness::tests::pause(false, &uri, &self.state).await;
        self.state.update_virtual_docs(&uri, &content);
        // Prepare the owner's disk view at the open boundary. A delayed
        // importer pass must not invalidate this same owner after an editor
        // request has already synchronized the stable opened source.
        #[cfg(feature = "native")]
        super::workspace_files::invalidate_changed_document_disk_project_state(self, &uri).await;
        if let Some(preparation) = &preparation {
            preparation.prepared(&self.state.documents);
        }
        #[cfg(all(test, feature = "native"))]
        super::document_readiness::tests::pause_tail(false, &uri, &self.state).await;
        if !document_readiness::current(&preparation) {
            return;
        }

        // The bounded worker starts parser/lint feedback promptly, then runs
        // the full type-diagnostic pass after an interactive grace. Opening a
        // file does not wait for either pass to finish.
        #[cfg(feature = "native")]
        if self.state.is_lsp_typecheck_enabled()
            && self.schedule_initial_diagnostics(uri.clone(), version)
        {
            return;
        }

        self.publish_diagnostics(&uri).await;
        #[cfg(feature = "native")]
        self.publish_importer_diagnostics_with_current_owner(&uri, Some(version), true)
            .await;
        #[cfg(not(feature = "native"))]
        self.publish_importer_diagnostics(&uri, Some(version)).await;
    }

    pub(super) async fn close_document(&self, params: DidCloseTextDocumentParams) {
        let uri = params.text_document.uri;
        let preparation = self.document_readiness.notification();
        let removed = self.state.documents.close_with_outcome(&uri);
        if let Some(preparation) = &preparation {
            if removed {
                preparation.accepted();
            } else {
                preparation.retire_absent_live_owner(&self.state.documents);
            }
        }
        // A duplicate close retains the accepted close's importer-restoration
        // authority. Its own ingress still fences legacy cleanup/first enqueue.
        #[cfg(feature = "native")]
        self.state.invalidate_workspace_project_source_contents();
        #[cfg(feature = "native")]
        if let Some(scheduler) = &self.initial_diagnostics {
            scheduler.discard_closed(&uri, &self.state.documents);
        }
        let project = self.for_document(&uri).await;
        #[cfg(feature = "native")]
        project.state.note_corsa_document_boundary();
        project
            .finish_close_document(uri, preparation.clone(), removed)
            .await;
        #[cfg(feature = "native")]
        if document_readiness::current(&preparation) {
            self.state.release_closed_child_contexts();
        }
    }

    async fn finish_close_document(
        &self,
        uri: tower_lsp::lsp_types::Url,
        preparation: NotificationOwner,
        removed: bool,
    ) {
        #[cfg(all(test, feature = "native"))]
        super::document_readiness::tests::pause(true, &uri, &self.state).await;
        if self.state.documents.contains(&uri) {
            return;
        }
        self.state.forget_closed_document(&uri);
        #[cfg(feature = "experimental-source-navigation")]
        self.notify_native_navigation(&uri);
        #[cfg(all(
            feature = "retained-program",
            not(feature = "experimental-source-navigation")
        ))]
        self.notify_retained_navigation(&uri);

        // Clean up virtual documents cache
        self.state.remove_virtual_docs(&uri);

        // Clear diagnostics
        let notification = self.client.publish_diagnostics(uri.clone(), vec![], None);
        futures::pin_mut!(notification);
        let mut enqueued = false;
        futures::future::poll_fn(|context| {
            let result = std::future::Future::poll(notification.as_mut(), context);
            if !enqueued {
                enqueued = true;
                // The pinned client enqueues on first poll, before any flush
                // backpressure. New opens therefore follow this close payload.
                if let Some(preparation) = &preparation {
                    if removed {
                        preparation.prepared(&self.state.documents);
                    } else {
                        preparation.unchanged(&self.state.documents);
                    }
                }
            }
            result
        })
        .await;
        #[cfg(all(test, feature = "native"))]
        super::document_readiness::tests::pause_tail(true, &uri, &self.state).await;
        if !document_readiness::current(&preparation) {
            return;
        }
        // Closing discards the unsaved dependency and restores disk types.
        // A concurrent reopen supersedes this refresh through None.
        self.publish_importer_diagnostics(&uri, None).await;
    }
}
