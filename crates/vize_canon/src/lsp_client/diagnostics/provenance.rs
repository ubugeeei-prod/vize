//! Read provenance while borrowing the current client world.

use super::{CorsaProjectClient, DiagnosticFetch, PhasedDiagnostic, String, cstr};
use crate::lsp_client::initial_diagnostics::native_diagnostics;

impl CorsaProjectClient {
    pub(crate) fn request_diagnostics_full_with_provenance(
        &mut self,
        uri: &str,
    ) -> Result<DiagnosticFetch, String> {
        let Some(document_uri) = self.prepare_diagnostics_read_document(uri)? else {
            // A derived API lineage does not own the editor's unsaved graph.
            // Read the full pull first, before the public batch conversion
            // strips related information and tags.
            if !self.can_use_attached_semantic_api()
                && uri.ends_with(".vue.ts")
                && self.document_texts.contains_key(uri)
                && let Some(batch) = self.request_diagnostics_batch_via_lsp(&[uri.into()])?
                && matches!(batch.as_slice(), [(returned, _)] if returned.as_str() == uri)
            {
                let mut pull = self
                    .diagnostics
                    .get(uri)
                    .cloned()
                    .ok_or_else(|| cstr!("Missing fresh editor diagnostics for {uri}"))?;
                if !pull.is_empty() && !self.can_use_attached_semantic_api() {
                    let evidence = self.editor_phase_evidence(uri);
                    crate::corsa_bridge::native_operation::checkpoint()?;
                    match evidence {
                        Ok(Some(rows)) => attach_matching_phases(&mut pull, &rows),
                        Ok(None) => {}
                        Err(error) => {
                            tracing::debug!(%error, "Keeping unphased editor diagnostics")
                        }
                    }
                }
                return Ok(self.store_file_diagnostics(uri, pull));
            }
            return self.request_diagnostics_full(uri);
        };
        let (result, _lease) = {
            let read = self.borrow_diagnostics_read_view(uri, &document_uri)?;
            let result = read.run_with_provenance();
            if !self.borrowed_diagnostics_read_is_current(&read) {
                return Err(cstr!(
                    "Corsa diagnostic snapshot is no longer current for {uri}"
                ));
            }
            (result?, read.into_lease())
        };
        // No await or transport mutation separates the checked view and commit.
        match result {
            Some(diagnostics) => Ok(self.store_file_diagnostics(uri, diagnostics)),
            None => self.request_lsp_diagnostics_or_cache(uri),
        }
    }

    fn editor_phase_evidence(
        &mut self,
        uri: &str,
    ) -> Result<Option<Vec<PhasedDiagnostic>>, String> {
        let document_uri = self.editor_document_uri(uri);
        self.refresh_acknowledged_editor_snapshot(&document_uri)?;
        let Some(session) = self.session.as_ref() else {
            return Ok(None);
        };
        let Some(text) = self.document_texts.get(uri) else {
            return Ok(None);
        };
        let snapshot = session.snapshot_lease();
        let rows = native_diagnostics::read_for_source(
            session.client(),
            &snapshot,
            session.project(),
            &document_uri,
            Some(text.as_str()),
        )?;
        Ok(rows.map(|rows| self.remap_phased_diagnostics(rows)))
    }
}

// Never add, remove, reorder or replace a diagnostic from the editor. A
// different packet (including related information) has no phase evidence.
fn attach_matching_phases(pull: &mut [PhasedDiagnostic], rows: &[PhasedDiagnostic]) {
    if pull.len() != rows.len()
        || !pull
            .iter()
            .zip(rows)
            .all(|(a, b)| a.diagnostic == b.diagnostic)
    {
        return;
    }
    for (row, evidence) in pull.iter_mut().zip(rows) {
        row.phase = evidence.phase;
    }
}

#[cfg(all(test, unix))]
mod tests;
