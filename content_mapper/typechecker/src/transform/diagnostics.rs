//! Vue diagnostics the mapper reports at authored ranges.

use vize_compiler_sfc::SfcError;

use super::{
    CONTENT_MAPPER_GENERATED_DIAGNOSTIC_CODE, CONTENT_MAPPER_SFC_PARSE_ERROR_CODE,
    ContentMapperDiagnostic,
};
use crate::authored_sfc::AuthoredSfc;
use crate::diagnostics::Diagnostic;

/// Point generation diagnostics, read on the analyzed text, at the authored
/// `source`, followed by the errors of lowering it.
pub(super) fn publish(
    authored: &AuthoredSfc<'_>,
    source: &str,
    mut diagnostics: Vec<Diagnostic>,
) -> Vec<ContentMapperDiagnostic> {
    for diagnostic in &mut diagnostics {
        (diagnostic.line, diagnostic.column) =
            authored.to_authored_line_column(diagnostic.line, diagnostic.column);
    }
    diagnostics
        .iter()
        .map(|diagnostic| generated_diagnostic(source, diagnostic))
        .chain(authored.preprocessing_errors().map(|error| {
            let (start, length) =
                checked_source_span(source, error.start as usize, error.end as usize);
            ContentMapperDiagnostic {
                message_text: error.message.into(),
                start,
                length,
                code: CONTENT_MAPPER_SFC_PARSE_ERROR_CODE,
            }
        }))
        .collect()
}

pub(super) fn sfc_parse_diagnostic(source: &str, error: &SfcError) -> ContentMapperDiagnostic {
    let (start, length) = error
        .loc
        .as_ref()
        .map(|loc| checked_source_span(source, loc.start, loc.end))
        .unwrap_or_else(|| checked_source_span(source, 0, 0));
    ContentMapperDiagnostic {
        message_text: error.message.clone(),
        start,
        length,
        code: CONTENT_MAPPER_SFC_PARSE_ERROR_CODE,
    }
}

fn generated_diagnostic(source: &str, diagnostic: &Diagnostic) -> ContentMapperDiagnostic {
    let index = vize_shared_lib::line_index::LineIndex::new(source);
    let start = index
        .line_col_to_offset(diagnostic.line, diagnostic.column)
        .unwrap_or(0);
    let (start, length) = checked_source_span(source, start, start);
    ContentMapperDiagnostic {
        message_text: diagnostic.message.clone(),
        start,
        length,
        code: CONTENT_MAPPER_GENERATED_DIAGNOSTIC_CODE,
    }
}

fn checked_source_span(source: &str, start: usize, end: usize) -> (usize, usize) {
    let start = start.min(source.len());
    let start = source.floor_char_boundary(start);
    let end = end.min(source.len()).max(start);
    let end = source.ceil_char_boundary(end);
    let default_length = source
        .get(start..)
        .and_then(|rest| rest.chars().next())
        .map_or(0, char::len_utf8);
    (start, end.saturating_sub(start).max(default_length))
}
