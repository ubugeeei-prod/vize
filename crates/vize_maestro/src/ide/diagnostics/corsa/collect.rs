//! Orchestration of Corsa diagnostic collection for a single SFC document.

use std::sync::Arc;

use tower_lsp::lsp_types::{Diagnostic, DiagnosticSeverity, NumberOrString, Range, Url};

use crate::server::ServerState;

#[cfg(test)]
use super::super::assembly_parity_custody as custody;
use super::super::{DiagnosticService, sources};
use super::collect_variant::{VariantProjectContext, collect_virtual_result_diagnostics};
use super::collect_virtual::{
    CorsaDocument, assemble_corsa_diagnostics, fetch_finished_diagnostics,
};
use vize_canon::{CorsaBridgeError, CorsaVueVirtualDocumentOptions};
use vize_l0::cstr;

/// One attempt either yields diagnostics (possibly empty for non-Corsa
/// reasons such as unsupported documents) or fails on a bridge call.
pub(super) enum CollectFailure {
    Unavailable,
    /// The backend session answered but the request failed; not retried.
    Request(CorsaBridgeError),
    /// A project-input change retired the editor mirror mid-preparation. The
    /// warm session is healthy: prepare once more instead of respawning it.
    Superseded,
    /// The backend process/transport is gone or unusable (crashed,
    /// OOM-killed, disconnected, or timed out). The carried bridge must be
    /// retired so a fresh session can be spawned (#3240, #3975).
    DeadBridge(Arc<vize_canon::CorsaBridge>, CorsaBridgeError),
}

pub(in crate::ide::diagnostics) enum CorsaDiagnostics {
    Complete(Vec<super::super::NativeDiagnostic>),
    Unavailable(Vec<Diagnostic>),
}

pub(super) fn classify(
    bridge: &Arc<vize_canon::CorsaBridge>,
    error: CorsaBridgeError,
) -> CollectFailure {
    match error {
        // Dependency overlays are parsed locally before a request reaches the
        // Corsa process. Keep the warm session when an in-progress SFC edit
        // cannot be projected; retiring it loses the last valid dependency
        // shape and makes open importers report a false TS2307 (#10027).
        CorsaBridgeError::CommunicationError(message)
            if message.starts_with("SFC parse error: ") =>
        {
            CollectFailure::Request(CorsaBridgeError::CommunicationError(message))
        }
        error if error.is_superseded_editor_mirror() => CollectFailure::Superseded,
        CorsaBridgeError::CommunicationError(_)
        | CorsaBridgeError::ProcessTerminated
        | CorsaBridgeError::Timeout => CollectFailure::DeadBridge(bridge.clone(), error),
        error => CollectFailure::Request(error),
    }
}

impl DiagnosticService {
    /// Collect diagnostics from the Corsa project-session backend.
    ///
    /// The backend is an external process that can die or stop answering
    /// mid-session. A failed bridge call therefore retires the unusable bridge
    /// and retries exactly once against a freshly spawned session, so the
    /// current publish can recover without another editor event. Repeated
    /// failures stay bounded: each collection performs at most one respawn,
    /// and spawn failures latch `corsa_init_failed`.
    pub(in crate::ide::diagnostics) async fn collect_corsa_diagnostics(
        state: &ServerState,
        uri: &Url,
    ) -> CorsaDiagnostics {
        Self::collect_corsa_diagnostics_with_first_failure(state, uri, None).await
    }

    pub(super) async fn collect_corsa_diagnostics_with_first_failure(
        state: &ServerState,
        uri: &Url,
        mut first_failure: Option<CollectFailure>,
    ) -> CorsaDiagnostics {
        for attempt in 0..2 {
            let result = match first_failure.take() {
                Some(failure) => Err(failure),
                None => Self::try_collect_corsa_diagnostics(state, uri).await,
            };
            match &result {
                Ok(found) => eprintln!("ART-BENCH attempt {attempt} ok {}", found.len()),
                Err(CollectFailure::Unavailable) => eprintln!("ART-BENCH attempt {attempt} unavailable"),
                Err(CollectFailure::Superseded) => eprintln!("ART-BENCH attempt {attempt} superseded"),
                Err(CollectFailure::Request(error)) => eprintln!("ART-BENCH attempt {attempt} request {error}"),
                Err(CollectFailure::DeadBridge(_, error)) => eprintln!("ART-BENCH attempt {attempt} dead {error}"),
            }
            match result {
                Ok(diagnostics) => return CorsaDiagnostics::Complete(diagnostics),
                Err(CollectFailure::Unavailable) => return CorsaDiagnostics::Unavailable(vec![]),
                // The input change also moved the request stamp, so a stale
                // caller discards this pass; the retry warms the newer mirror.
                Err(CollectFailure::Superseded) if attempt == 0 => {
                    tracing::debug!("corsa editor mirror superseded for {uri}; preparing again");
                }
                Err(CollectFailure::Superseded) => return CorsaDiagnostics::Unavailable(vec![]),
                Err(CollectFailure::DeadBridge(bridge, error)) if attempt == 0 => {
                    #[cfg(test)]
                    custody::error(state, uri, "dead_bridge_retry", attempt, &error);
                    tracing::warn!(
                        "corsa backend unreachable for {uri} ({error}); respawning and retrying"
                    );
                    state.retire_corsa_bridge(&bridge);
                }
                Err(CollectFailure::DeadBridge(_, error)) => {
                    #[cfg(test)]
                    custody::error(state, uri, "dead_bridge_failed", attempt, &error);
                    tracing::warn!("corsa retry failed for {uri}: {error}");
                    return CorsaDiagnostics::Unavailable(match error {
                        CorsaBridgeError::Timeout => vec![typecheck_timed_out_hint()],
                        _ => vec![],
                    });
                }
                Err(CollectFailure::Request(error)) => {
                    #[cfg(test)]
                    custody::error(state, uri, "collection_request_error", attempt, &error);
                    tracing::warn!("corsa request failed for {uri}: {error}");
                    // A bound that fires has to be visible. Returning an empty
                    // list would make a timed-out pass indistinguishable from a
                    // clean file, which is the silence #3376 is about.
                    return CorsaDiagnostics::Unavailable(match error {
                        CorsaBridgeError::Configuration(message) => {
                            vec![project_configuration_error(&message)]
                        }
                        CorsaBridgeError::Timeout => vec![typecheck_timed_out_hint()],
                        _ => vec![],
                    });
                }
            }
        }
        CorsaDiagnostics::Unavailable(vec![])
    }

    async fn try_collect_corsa_diagnostics(
        state: &ServerState,
        uri: &Url,
    ) -> Result<Vec<super::super::NativeDiagnostic>, CollectFailure> {
        tracing::info!("collect_corsa_diagnostics: {}", uri);

        if super::collect_script::is_script_uri(uri) {
            return Self::try_collect_corsa_script_diagnostics(state, uri).await;
        }

        // Only process .vue files
        if !uri.path().ends_with(".vue") {
            tracing::debug!("skipping non-vue file: {}", uri);
            return Ok(vec![]);
        }

        // Share the exact document revision up front: every `.await` below (bridge
        // acquisition, the background declaration scan, the bridge calls) can
        // hand the single executor thread to another queued handler, and a live
        // `documents.get` shard guard would deadlock the server against that
        // handler's `didOpen`/`didChange`/`didClose` write (#3315).
        let Some((revision, content)) = state
            .documents
            .get(uri)
            .map(|document| (document.revision(), document.text_snapshot()))
        else {
            tracing::warn!("document not found: {}", uri);
            return Ok(vec![]);
        };

        // Get the shared Corsa bridge.
        tracing::info!("getting corsa bridge...");
        let Some(bridge) = state.get_corsa_bridge().await else {
            tracing::warn!("corsa bridge not available");
            return Err(CollectFailure::Unavailable);
        };
        tracing::info!("corsa bridge acquired");

        // Generate virtual TypeScript
        let is_art_file = uri.path().ends_with(".art.vue");
        let options_api = state.options_api_enabled();
        let legacy_vue2 = state.legacy_vue2_enabled();
        let virtual_ts_options = state.editor_virtual_ts_options().await;
        // Incrementally refreshed: documents unchanged since the last pass
        // keep their cached text instead of being copied out of their ropes
        // again, so a keystroke costs one document rather than every open
        // one (#3442). The snapshot is owned and lock-free, so holding it
        // across the bridge `.await` below is safe (#3315).
        let cached_overlays = state.corsa_overlays();
        let overlays = cached_overlays
            .iter()
            .map(|(path, text)| (path.clone(), text.as_str()))
            .collect::<Vec<(std::path::PathBuf, &str)>>();
        let document_options = CorsaVueVirtualDocumentOptions {
            options_api,
            legacy_vue2,
            jsx_typecheck: state.jsx_typecheck_enabled(),
            experimental_patterned_template: state.patterned_template_enabled(),
            preserve_event_navigation: true,
            dialect: state.type_checker_vue_version(),
        };
        #[cfg(test)]
        custody::record(state, uri, "prepared", || {
            serde_json::json!({"source":content.as_str(),"revision":revision,
                "stamp":vize_l0::cstr!("{:?}",state.corsa_request_stamp()),
                "document_options":vize_l0::cstr!("{document_options:?}"),
                "virtual_options":vize_l0::cstr!("{virtual_ts_options:?}")})
        });
        let mut resolved_dependencies = Vec::new();
        // Every virtual document projecting this SFC is synced first; the one
        // assembly pass then sees the file's complete diagnostic set.
        let mut documents = Vec::new();
        let mut finished = Vec::new();
        if is_art_file {
            let Ok(descriptor) = Self::descriptor_for_collect(state, uri, &content) else {
                tracing::warn!("failed to parse art sfc {}", uri);
                return Ok(vec![]);
            };
            let Some(art_virtual) = Self::generate_virtual_ts_for_art_with_dependencies(
                &content,
                &descriptor,
                &virtual_ts_options,
            ) else {
                tracing::warn!("failed to generate virtual ts for {}", uri);
                return Ok(
                    super::virtual_ts_art::invalid_art_diagnostic(&content, &descriptor)
                        .into_iter()
                        .map(Into::into)
                        .collect(),
                );
            };
            for variant in art_virtual.variants {
                let (document, variant_finished, dependencies) =
                    collect_virtual_result_diagnostics(
                        &bridge,
                        super::virtual_ts_art::art_variant_virtual_name(uri, variant.variant_index),
                        variant.virtual_result,
                        VariantProjectContext {
                            options: document_options,
                            overlays: &overlays,
                            virtual_ts_options: &virtual_ts_options,
                        },
                        documents.len(),
                    )
                    .await
                    .map_err(|error| classify(&bridge, error))?;
                documents.push(document);
                finished.extend(variant_finished);
                resolved_dependencies.extend(dependencies);
            }
        } else {
            let Ok(source_path) = uri.to_file_path() else {
                tracing::warn!("cannot derive source path for {}", uri);
                return Ok(vec![]);
            };
            let opened = bridge
                .open_vue_virtual_document_with_borrowed_overlays_and_options(
                    &source_path,
                    &content,
                    document_options,
                    &overlays,
                    &virtual_ts_options,
                )
                .await
                .map_err(|error| classify(&bridge, error))?;
            #[cfg(test)]
            state.record_editor_project_open("diagnostics", uri, &content, &opened);
            #[cfg(test)]
            custody::record(
                state,
                uri,
                "opened",
                || serde_json::json!({"request_uri":opened.request_uri,"mirror_root":opened.session_project_root}),
            );
            resolved_dependencies.extend(opened.resolved_dependencies.iter().cloned());
            let (virtual_uri, virtual_result) =
                Self::virtual_ts_result_from_corsa_vue_document(opened);
            #[cfg(test)]
            custody::generated(state, uri, &virtual_uri);
            let document = CorsaDocument::from_result(virtual_result);
            finished.extend(
                fetch_finished_diagnostics(&bridge, &virtual_uri, &document, documents.len())
                    .await
                    .map_err(|error| classify(&bridge, error))?,
            );
            documents.push(document);
        }

        if !is_art_file
            && content.contains("<art")
            && let Ok(descriptor) = Self::descriptor_for_collect(state, uri, &content)
        {
            for (variant_index, inline_virtual) in Self::generate_virtual_ts_for_inline_art_variants(
                uri,
                &content,
                &descriptor,
                options_api,
                legacy_vue2,
                &virtual_ts_options,
            ) {
                let (document, variant_finished, dependencies) =
                    collect_virtual_result_diagnostics(
                        &bridge,
                        cstr!(
                            "{}.inline_art_{variant_index}.ts",
                            uri.to_file_path()
                                .map_err(|_| CollectFailure::Request(
                                    CorsaBridgeError::CommunicationError("invalid file URI".into())
                                ))?
                                .display()
                        )
                        .to_string(),
                        inline_virtual,
                        VariantProjectContext {
                            options: document_options,
                            overlays: &overlays,
                            virtual_ts_options: &virtual_ts_options,
                        },
                        documents.len(),
                    )
                    .await
                    .map_err(|error| classify(&bridge, error))?;
                documents.push(document);
                finished.extend(variant_finished);
                resolved_dependencies.extend(dependencies);
            }
        }

        state.record_typecheck_dependencies(uri, revision, &resolved_dependencies);

        // One authored problem inside the shared script context is reported by
        // every variant document that includes it; the assembly pass runs over
        // the whole set, so it lands once.
        Ok(assemble_corsa_diagnostics(&content, &documents, finished))
    }
}

/// A skipped `extends` keeps typed services running with the rest of the
/// chain, but stays visible next to them like `tsc`'s TS6053.
pub(in crate::ide::diagnostics) fn configuration_disclosures(
    state: &ServerState,
) -> Vec<Diagnostic> {
    state
        .unresolved_tsconfig_extends()
        .iter()
        .map(|unresolved| project_configuration_error(&unresolved.configuration_message()))
        .collect()
}

fn project_configuration_error(message: &str) -> Diagnostic {
    Diagnostic {
        range: Range::default(),
        severity: Some(DiagnosticSeverity::ERROR),
        code: Some(NumberOrString::String("configuration-error".to_string())),
        source: Some(sources::TYPE_CHECKER.to_string()),
        message: vize_l0::cstr!("Configuration error: {message}").into(),
        ..Default::default()
    }
}

/// Diagnostic published when a Corsa request outran the bridge's hard bound.
///
/// The bound is enforced by the bridge worker thread, because the request is
/// synchronous IPC and no async `timeout` around it can ever be polled
/// (#3376). This diagnostic is how the enforcement reaches the client — the
/// publish arriving promptly, and saying why the types are missing, is the
/// observable difference from a frozen server.
pub(in crate::ide::diagnostics) fn typecheck_timed_out_hint() -> Diagnostic {
    Diagnostic {
        range: Range::default(),
        severity: Some(DiagnosticSeverity::WARNING),
        code: Some(NumberOrString::String("typecheck-timed-out".to_string())),
        source: Some(sources::TYPE_CHECKER.to_string()),
        message: "Type checking timed out for this file: the Corsa runtime did not \
            answer within the request timeout, so type errors are missing from \
            these diagnostics."
            .to_string(),
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use vize_canon::{CorsaBridge, CorsaBridgeError};
    use vize_l0::cstr;

    use super::{CollectFailure, classify};

    #[test]
    fn a_timed_out_backend_is_retired_for_the_bounded_retry() {
        let bridge = Arc::new(CorsaBridge::new());

        match classify(&bridge, CorsaBridgeError::Timeout) {
            CollectFailure::DeadBridge(failed, CorsaBridgeError::Timeout) => {
                assert!(Arc::ptr_eq(&failed, &bridge));
            }
            _ => panic!("a timeout must replace the unusable backend"),
        }
    }

    #[test]
    fn an_answered_backend_error_does_not_replace_the_session() {
        let bridge = Arc::new(CorsaBridge::new());
        let error = CorsaBridgeError::ResponseError {
            code: -1,
            message: "bad request".into(),
        };

        assert!(matches!(
            classify(&bridge, error),
            CollectFailure::Request(CorsaBridgeError::ResponseError { .. })
        ));
    }

    #[test]
    fn local_configuration_failure_is_visible_without_retiring_the_backend() {
        let bridge = Arc::new(CorsaBridge::new());
        let message = "cannot resolve tsconfig extends \"./base.json\" from /app/tsconfig.json";
        assert!(matches!(
            classify(&bridge, CorsaBridgeError::Configuration(message.into())),
            CollectFailure::Request(CorsaBridgeError::Configuration(_))
        ));
        assert_eq!(
            serde_json::to_value(super::project_configuration_error(message)).unwrap(),
            serde_json::json!({
                "range":{"start":{"line":0,"character":0},"end":{"line":0,"character":0}},
                "severity":1,"code":"configuration-error","source":"vize/types",
                "message":"Configuration error: cannot resolve tsconfig extends \"./base.json\" from /app/tsconfig.json"
            })
        );
    }

    #[test]
    fn a_superseded_editor_mirror_preserves_the_backend_session() {
        let bridge = Arc::new(CorsaBridge::new());
        let superseded = CorsaBridgeError::superseded_editor_mirror();
        assert!(superseded.is_superseded_editor_mirror());
        assert!(matches!(
            classify(&bridge, superseded),
            CollectFailure::Superseded
        ));

        let transport = CorsaBridgeError::CommunicationError("broken pipe".into());
        assert!(!transport.is_superseded_editor_mirror());
        assert!(matches!(
            classify(&bridge, transport),
            CollectFailure::DeadBridge(_, CorsaBridgeError::CommunicationError(_))
        ));
    }

    #[test]
    fn imported_sfc_parse_failure_preserves_the_backend_session() {
        let bridge = Arc::new(CorsaBridge::new());
        let message = "Malformed <template> block: the closing tag is missing.";

        let error_message = cstr!("SFC parse error: {message}");
        let error = CorsaBridgeError::CommunicationError(error_message.clone());

        match classify(&bridge, error) {
            CollectFailure::Request(CorsaBridgeError::CommunicationError(actual)) => {
                assert_eq!(actual, error_message);
            }
            _ => panic!("a local SFC parse error must preserve the backend session"),
        }
    }
}
