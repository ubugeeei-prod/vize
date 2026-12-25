//! Type diagnostic collection.
//!
//! Converts vize_typechecker type check results into LSP diagnostics,
//! including support for the legacy vize_typechecker type checker and
//! batch type checking via Corsa.
#![expect(
    clippy::disallowed_methods,
    reason = "`to_string()` builds the std `String` values tower_lsp::lsp_types payloads take"
)]

use tower_lsp::lsp_types::{
    CodeDescription, Diagnostic, DiagnosticRelatedInformation, DiagnosticSeverity, Location,
    NumberOrString, Position, Range, Url,
};
use vize_typechecker::{
    SfcTypeCheckOptions as TypeCheckOptions, SfcTypeSeverity as TypeSeverity, type_check_sfc,
    type_check_sfc_with_legacy_vue2, type_check_sfc_with_options_api,
};

use super::{LspTypeCheckOptions, TypeService};
use crate::server::ServerState;

impl TypeService {
    /// Collect type diagnostics for a document using the strict type checker.
    pub fn collect_diagnostics(state: &ServerState, uri: &Url) -> Vec<Diagnostic> {
        let cfg = state.get_type_checker_config();
        Self::collect_diagnostics_with_options(
            state,
            uri,
            &LspTypeCheckOptions {
                strict: cfg.strict,
                check_props: cfg.check_props,
                check_emits: cfg.check_emits,
                check_template_bindings: cfg.check_template_bindings,
                check_reactivity: cfg.check_reactivity,
                check_setup_context: cfg.check_setup_context,
                check_invalid_exports: cfg.check_invalid_exports,
                check_fallthrough_attrs: cfg.check_fallthrough_attrs,
                options_api: state.options_api_enabled(),
                legacy_vue2: state.legacy_vue2_enabled(),
            },
        )
    }

    /// Collect type diagnostics with custom options.
    pub fn collect_diagnostics_with_options(
        state: &ServerState,
        uri: &Url,
        lsp_options: &LspTypeCheckOptions,
    ) -> Vec<Diagnostic> {
        let Some(content) = state.documents.text_snapshot(uri) else {
            return vec![];
        };

        // Use vize_typechecker's strict type checker
        let options = TypeCheckOptions {
            filename: uri.path().to_string().into(),
            strict: lsp_options.strict,
            check_props: lsp_options.check_props,
            check_emits: lsp_options.check_emits,
            check_template_bindings: lsp_options.check_template_bindings,
            check_reactivity: lsp_options.check_reactivity,
            check_setup_context: lsp_options.check_setup_context,
            check_invalid_exports: lsp_options.check_invalid_exports,
            check_fallthrough_attrs: lsp_options.check_fallthrough_attrs,
            include_virtual_ts: false,
            experimental_in_tag_comments: false,
            experimental_patterned_template: state.patterned_template_enabled(),
            experimental_strict_slot_children: false,
        };

        let result = if lsp_options.legacy_vue2 {
            type_check_sfc_with_legacy_vue2(&content, &options)
        } else if lsp_options.options_api {
            type_check_sfc_with_options_api(&content, &options)
        } else {
            type_check_sfc(&content, &options)
        };

        // Convert to LSP diagnostics
        result
            .diagnostics
            .into_iter()
            .map(|diag| {
                let (start_line, start_col) = offset_to_line_col(&content, diag.start as usize);
                let (end_line, end_col) = offset_to_line_col(&content, diag.end as usize);

                // Build related information if present
                let related_information: Option<Vec<DiagnosticRelatedInformation>> = if diag
                    .related
                    .is_empty()
                {
                    None
                } else {
                    Some(
                        diag.related
                            .iter()
                            .map(|rel| {
                                let (rel_start_line, rel_start_col) =
                                    offset_to_line_col(&content, rel.start as usize);
                                let (rel_end_line, rel_end_col) =
                                    offset_to_line_col(&content, rel.end as usize);

                                #[expect(clippy::disallowed_macros, reason = "`format!` builds the std `String` values tower_lsp::lsp_types payloads take")]
                                DiagnosticRelatedInformation {
                                    location: Location {
                                        uri: rel
                                            .filename
                                            .as_ref()
                                            .and_then(|f| Url::parse(&format!("file://{}", f)).ok())
                                            .unwrap_or_else(|| uri.clone()),
                                        range: Range {
                                            start: Position {
                                                line: rel_start_line,
                                                character: rel_start_col,
                                            },
                                            end: Position {
                                                line: rel_end_line,
                                                character: rel_end_col,
                                            },
                                        },
                                    },
                                    #[expect(clippy::disallowed_methods, reason = "`to_string()` builds the std `String` values tower_lsp::lsp_types payloads take")]
                                    message: rel.message.to_string(),
                                }
                            })
                            .collect(),
                    )
                };

                // Build help message
                #[expect(clippy::disallowed_macros, reason = "`format!` builds the std `String` values tower_lsp::lsp_types payloads take")]
                let message = if let Some(ref help) = diag.help {
                    format!("{}\n\nHelp: {}", diag.message, help)
                } else {
                    #[expect(clippy::disallowed_methods, reason = "`to_string()` builds the std `String` values tower_lsp::lsp_types payloads take")]
                    diag.message.to_string()
                };

                // Build code description URL
                #[expect(clippy::disallowed_macros, reason = "`format!` builds the std `String` values tower_lsp::lsp_types payloads take")]
                let code_description = diag.code.as_ref().and_then(|code| {
                    Url::parse(&format!(
                        "https://github.com/ubugeeei-prod/vize/wiki/type-errors#{}",
                        code
                    ))
                    .ok()
                    .map(|href| CodeDescription { href })
                });

                Diagnostic {
                    range: Range {
                        start: Position {
                            line: start_line,
                            character: start_col,
                        },
                        end: Position {
                            line: end_line,
                            character: end_col,
                        },
                    },
                    severity: Some(match diag.severity {
                        TypeSeverity::Error => DiagnosticSeverity::ERROR,
                        TypeSeverity::Warning => DiagnosticSeverity::WARNING,
                        TypeSeverity::Info => DiagnosticSeverity::INFORMATION,
                        TypeSeverity::Hint => DiagnosticSeverity::HINT,
                    }),
                    #[expect(clippy::disallowed_methods, reason = "`to_string()` builds the std `String` values tower_lsp::lsp_types payloads take")]
                    code: diag.code.map(|c| NumberOrString::String(c.to_string())),
                    code_description,
                    source: Some("vize/types".to_string()),
                    message,
                    related_information,
                    ..Default::default()
                }
            })
            .collect()
    }

    /// Collect diagnostics using the legacy vize_typechecker type checker.
    /// This is kept for backwards compatibility and can be removed later.
    #[deprecated(
        note = "Use collect_diagnostics which uses the stricter vize_typechecker type checker"
    )]
    pub fn collect_diagnostics_legacy(state: &ServerState, uri: &Url) -> Vec<Diagnostic> {
        let Some(content) = state.documents.text_snapshot(uri) else {
            return vec![];
        };

        let Some(descriptor) = state.sfc_descriptor(uri, &content) else {
            return vec![];
        };

        let Some(ref template) = descriptor.template else {
            return vec![];
        };

        // Build type context from script
        let ctx = Self::build_type_context(&descriptor);

        // Run type checker
        let checker = vize_typechecker::TypeChecker::new();
        let result = checker.check_template(&template.content, &ctx);

        // Template block offset
        let template_start_line = template.loc.start_line as u32;

        // Convert to LSP diagnostics
        result
            .diagnostics
            .into_iter()
            .map(|diag| {
                let (start_line, start_col) =
                    offset_to_line_col(&template.content, diag.start as usize);
                let (end_line, end_col) = offset_to_line_col(&template.content, diag.end as usize);

                Diagnostic {
                    range: Range {
                        start: Position {
                            line: template_start_line.saturating_sub(1) + start_line,
                            character: start_col,
                        },
                        end: Position {
                            line: template_start_line.saturating_sub(1) + end_line,
                            character: end_col,
                        },
                    },
                    severity: Some(match diag.severity {
                        vize_typechecker::TypeSeverity::Error => DiagnosticSeverity::ERROR,
                        vize_typechecker::TypeSeverity::Warning => DiagnosticSeverity::WARNING,
                    }),
                    code: Some(NumberOrString::Number(diag.code.code() as i32)),
                    source: Some("vize/types".to_string()),
                    #[expect(clippy::disallowed_methods, reason = "`to_string()` builds the std `String` values tower_lsp::lsp_types payloads take")]
                    message: diag.message.to_string(),
                    ..Default::default()
                }
            })
            .collect()
    }

    /// Run batch type checking on the entire project.
    ///
    /// This uses the Corsa CLI to perform comprehensive TypeScript type checking
    /// on all Vue SFC files in the project. Results are cached for fast access.
    #[cfg(feature = "native")]
    pub fn run_batch_type_check(state: &ServerState) -> Option<super::BatchTypeCheckSummary> {
        let result = state.run_batch_type_check()?;

        Some(super::BatchTypeCheckSummary {
            file_count: state
                .get_batch_checker()
                .map(|c| c.read().file_count())
                .unwrap_or(0),
            error_count: result.error_count(),
            warning_count: result.warning_count(),
            success: result.success,
        })
    }

    /// Check if batch type checking is available.
    #[cfg(feature = "native")]
    pub fn is_batch_available(state: &ServerState) -> bool {
        state.get_batch_checker().is_some()
    }

    /// Get batch type check diagnostics for a specific file.
    #[cfg(feature = "native")]
    pub fn get_batch_diagnostics_for_file(
        state: &ServerState,
        uri: &Url,
    ) -> Vec<vize_typechecker::BatchDiagnostic> {
        let file_path = match uri.to_file_path() {
            Ok(p) => p,
            Err(_) => return vec![],
        };

        let cache = state.get_batch_cache();
        cache.get_diagnostics(&file_path)
    }

    /// Invalidate batch type check cache.
    /// Should be called when files are modified.
    #[cfg(feature = "native")]
    pub fn invalidate_batch_cache(state: &ServerState) {
        state.invalidate_batch_cache();
    }
}

/// Convert byte offset to (line, column), both 0-indexed for LSP.
///
/// Shared, UTF-16-correct implementation in `vize_shared_lib::line_index` (#1389).
pub(super) use vize_shared_lib::line_index::offset_to_line_col;

#[cfg(test)]
mod diagnostics_tests;
