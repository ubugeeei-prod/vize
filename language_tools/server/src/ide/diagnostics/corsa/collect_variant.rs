//! Synchronize authored art variants through the canonical native project.

use super::super::VirtualTsResult;
use super::collect_virtual::{CorsaDocument, CorsaFinished, fetch_finished_diagnostics};

/// A generated art variant shares the native project and dependency graph with
/// regular Vue and script documents. Relative-only in-memory mirrors cannot
/// participate in native TypeScript module resolution.
pub(super) struct VariantProjectContext<'a> {
    pub options: vize_typechecker_session::CorsaVueVirtualDocumentOptions,
    pub overlays: &'a [(std::path::PathBuf, &'a str)],
    pub virtual_ts_options: &'a vize_typechecker::virtual_ts::VirtualTsOptions,
}

/// Sync one art variant document and fetch its finished diagnostics; the
/// caller assembles every document of the SFC together.
pub(super) async fn collect_virtual_result_diagnostics(
    bridge: &std::sync::Arc<vize_typechecker_session::CorsaBridge>,
    virtual_name: String,
    mut virtual_result: VirtualTsResult,
    project: VariantProjectContext<'_>,
    index: usize,
) -> Result<
    (CorsaDocument, Vec<CorsaFinished>, Vec<std::path::PathBuf>),
    vize_typechecker_session::CorsaBridgeError,
> {
    let opened = bridge
        .open_script_virtual_document_with_vue_dependencies(
            vize_typechecker_session::CorsaScriptVirtualDocumentRequest {
                source_path: std::path::Path::new(&virtual_name),
                request_path: &virtual_name,
                code: &virtual_result.code,
                source_type: oxc_span::SourceType::ts(),
                options: project.options,
                overlays: project.overlays,
                virtual_ts_options: project.virtual_ts_options,
            },
        )
        .await?;
    virtual_result.semantic_links = super::semantic_links_after_import_rewrite(
        virtual_result.semantic_links,
        &opened.import_source_map,
    );
    virtual_result.code = opened.code;
    virtual_result.import_source_map = opened.import_source_map;
    let document = CorsaDocument::from_result(virtual_result);
    let finished =
        fetch_finished_diagnostics(bridge, opened.request_uri.as_str(), &document, index).await?;
    Ok((document, finished, opened.resolved_dependencies))
}
