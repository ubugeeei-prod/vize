//! Read provenance while borrowing the current client world.

use super::{CorsaProjectClient, DiagnosticFetch, PhasedDiagnostic, String, cstr};
use crate::{
    file_uri::{file_uri_to_path, path_to_typescript_name},
    lsp_client::{
        editor_lsp::snapshot_source::decode_lifetime_project_snapshot_text,
        initial_diagnostics::native_diagnostics,
    },
};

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
                    eprintln!("ART-BENCH pull {}", serde_json::to_string(&pull).unwrap());
                    match &evidence {
                        Ok(Some(rows)) => eprintln!("ART-BENCH rows {}", serde_json::to_string(rows).unwrap()),
                        Ok(None) => eprintln!("ART-BENCH rows none"),
                        Err(error) => eprintln!("ART-BENCH rows error {error}"),
                    }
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
            eprintln!("ART-BENCH no session");
            return Ok(None);
        };
        let Some(text) = self.document_texts.get(uri) else {
            return Ok(None);
        };
        let snapshot = session.snapshot_lease();
        // Keep the compiler ABI unchanged. Establish byte ownership with
        // the typed SDK on exactly the lease used for the compiler kinds.
        let Some(path) = file_uri_to_path(&document_uri).filter(|path| path.is_absolute()) else {
            return Ok(None);
        };
        let name = path_to_typescript_name(&path);
        let client = session.client();
        let project = session.project();
        let Some(encoded) = corsa::runtime::block_on(client.get_source_file(
            snapshot.handle.clone(),
            project.id.clone(),
            name.as_str(),
        ))
        .map_err(|error| cstr!("Cannot verify the editor source: {error}"))?
        else {
            eprintln!("ART-BENCH no source file {name}");
            return Ok(None);
        };
        if decode_lifetime_project_snapshot_text(&encoded, &name) != Ok(text.as_str()) {
            eprintln!("ART-BENCH text differs {:?}", decode_lifetime_project_snapshot_text(&encoded, &name).map(str::len));
            return Ok(None);
        }
        let rows = native_diagnostics::read(client, &snapshot, project, &document_uri)?;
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

#[test]
fn phase_evidence_requires_the_complete_unchanged_editor_packet() {
    use crate::corsa_bridge::DiagnosticPhase;
    let first = PhasedDiagnostic::unknown(lsp_types::Diagnostic::default());
    let mut second = first.clone();
    second.diagnostic.range.end.character = 1;
    let mut pull = [first.clone(), second.clone()];
    let mut evidence = pull.clone();
    evidence[0].phase = DiagnosticPhase::Syntactic;
    evidence[1].phase = DiagnosticPhase::Semantic;
    attach_matching_phases(&mut pull, &evidence[..1]);
    assert!(pull.iter().all(|row| row.phase == DiagnosticPhase::Unknown));
    let mut different = evidence.clone();
    different[1].diagnostic.data = Some(serde_json::Value::Bool(true));
    attach_matching_phases(&mut pull, &different);
    assert!(pull.iter().all(|row| row.phase == DiagnosticPhase::Unknown));
    attach_matching_phases(&mut pull, &evidence);
    assert_eq!(pull[0].diagnostic, first.diagnostic);
    assert_eq!(pull[1].diagnostic, second.diagnostic);
    assert_eq!(pull[0].phase, DiagnosticPhase::Syntactic);
    assert_eq!(pull[1].phase, DiagnosticPhase::Semantic);
}
