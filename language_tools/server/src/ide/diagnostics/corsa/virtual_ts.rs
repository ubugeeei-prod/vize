//! Virtual TypeScript generation from Vue SFCs and `.art.vue` files.

#[cfg(test)]
use tower_lsp::lsp_types::Url;

use super::super::{DiagnosticService, VirtualTsResult};
#[cfg(test)]
use vize_typechecker::ImportRewriter;
use vize_typechecker::ImportSourceMap;
use vize_typechecker_session::CorsaVueVirtualDocument;

impl DiagnosticService {
    pub(in crate::ide) fn virtual_ts_result_from_corsa_vue_document(
        opened: CorsaVueVirtualDocument,
    ) -> (std::string::String, VirtualTsResult) {
        (
            opened.request_uri.to_string(),
            VirtualTsResult::from_projection(opened.code, opened.mapping, opened.import_source_map),
        )
    }

    /// Generate virtual TypeScript for a Vue SFC.
    #[cfg(test)]
    pub(in crate::ide) fn generate_virtual_ts(
        uri: &Url,
        content: &str,
        options_api: bool,
        legacy_vue2: bool,
    ) -> Option<VirtualTsResult> {
        use std::path::Path;
        use vize_typechecker::{
            batch::{VueDocumentVirtualTsOptions, generate_vue_document_virtual_ts_with_options},
            virtual_ts::VirtualTsOptions,
        };

        let virtual_ts_options = VirtualTsOptions::default();
        let rewriter = ImportRewriter::new();
        let generated = generate_vue_document_virtual_ts_with_options(
            Path::new(uri.path()),
            content,
            &virtual_ts_options,
            &rewriter,
            false,
            VueDocumentVirtualTsOptions {
                options_api,
                legacy_vue2,
                preserve_event_navigation: true,
                configured_global_template_ref: false,
                imports_alias_template_ref: false,
                dialect: Default::default(),
                preserve_missing_vue_diagnostics: false,
                experimental_patterned_template: false,
            },
        )
        .ok()?;

        // The generated code is the same rewritten `.vue.ts` document that
        // CorsaBridge syncs for editor sessions; this helper keeps the mapping
        // metadata available to tests without owning dependency synchronization.
        Some(VirtualTsResult::from_projection(
            generated.code,
            generated.mapping,
            generated.import_source_map,
        ))
    }
}

impl VirtualTsResult {
    /// A synced document from Canon's projection: span links stay in
    /// pre-rewrite coordinates, semantic links move into the rewritten code.
    pub(in crate::ide) fn from_projection(
        code: vize_shared_lib::String,
        mapping: vize_typechecker::virtual_ts::ProjectionMapping,
        import_source_map: ImportSourceMap,
    ) -> Self {
        // Inference copies report authored diagnostics, but must not replace
        // the original declared-property owner for hover, completion or edits.
        // Move each row once; keeping a second complete navigation Vec would
        // double mapping storage for every synced SFC.
        let mut diagnostic_indices = mapping
            .rows()
            .enumerate()
            .filter_map(|(index, row)| {
                (row.meta.features == vize_typechecker::virtual_ts::ProjectionFeatures::DIAGNOSTICS)
                    .then_some(index)
            })
            .collect::<Vec<_>>()
            .into_iter()
            .peekable();
        let (mut source_mappings, semantic_links, prop_default_key_links) =
            mapping.into_binding_parts();
        let mut index = 0;
        let diagnostic_mappings = source_mappings
            .extract_if(.., |_| {
                let diagnostic_only = diagnostic_indices.next_if_eq(&index).is_some();
                index += 1;
                diagnostic_only
            })
            .collect();
        Self {
            code,
            source_mappings,
            diagnostic_mappings,
            semantic_links: semantic_links_after_import_rewrite(semantic_links, &import_source_map),
            prop_default_key_links: semantic_links_after_import_rewrite(
                prop_default_key_links,
                &import_source_map,
            ),
            import_source_map,
        }
    }
}

pub(in crate::ide) fn semantic_links_after_import_rewrite(
    links: Vec<vize_typechecker::virtual_ts::VizeSemanticLink>,
    import_source_map: &ImportSourceMap,
) -> Vec<vize_typechecker::virtual_ts::VizeSemanticLink> {
    links
        .into_iter()
        .map(|mut link| {
            link.source_range = rewrite_range(link.source_range, import_source_map);
            link.target_range = rewrite_range(link.target_range, import_source_map);
            link
        })
        .collect()
}

/// Map a pre-rewrite generated TypeScript range into the post-rewrite code
/// held by [`VirtualTsResult::code`].
fn rewrite_range(
    range: std::ops::Range<usize>,
    import_source_map: &ImportSourceMap,
) -> std::ops::Range<usize> {
    import_source_map.get_virtual_offset(range.start as u32) as usize
        ..import_source_map.get_virtual_offset(range.end as u32) as usize
}

#[cfg(test)]
mod tests {
    use super::VirtualTsResult;

    #[test]
    fn projection_result_retains_the_generated_code_allocation() {
        let code: vize_shared_lib::String = "generated".repeat(4_096).into();
        let allocation = code.as_ptr();
        let result = VirtualTsResult::from_projection(
            code,
            vize_typechecker::virtual_ts::ProjectionMapping::default(),
            vize_typechecker::ImportSourceMap::empty(),
        );

        assert_eq!(result.code.as_ptr(), allocation);
    }
}
