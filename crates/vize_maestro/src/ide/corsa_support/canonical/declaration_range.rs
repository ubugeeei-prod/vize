//! Native declaration ranges may include an unmapped generated leading comment.

use oxc_syntax::{
    identifier::{FF, TAB, VT, is_irregular_whitespace},
    line_terminator::{CR, LF, is_irregular_line_terminator},
};
use tower_lsp::lsp_types::{Location, Range, Url};
use vize_l0::line_index::LineBreaks;

use super::{CanonicalVirtualDocument, IndexedDocument, uri_index};
use crate::ide::{IdeContext, diagnostics::VirtualTsResult};

pub(crate) fn map_canonical_declaration_location(
    ctx: &IdeContext<'_>,
    document: &CanonicalVirtualDocument,
    uri: &Url,
    range: Range,
    selection: Range,
) -> Option<Location> {
    let (uri, source, result) =
        match uri_index::matching_document(ctx.state, document, uri.as_str())? {
            IndexedDocument::Primary => (
                &document.source_uri,
                ctx.content.as_str(),
                &document.virtual_result,
            ),
            IndexedDocument::Dependency(dependency) => (
                &dependency.source_uri,
                dependency.source.as_str(),
                &dependency.virtual_result,
            ),
            IndexedDocument::Materialized(source)
                if source.mapping_kind == vize_canon::CorsaMaterializedMappingKind::Generated =>
            {
                (
                    &source.source_uri,
                    source.source.as_str(),
                    &source.virtual_result,
                )
            }
            IndexedDocument::Materialized(_) => return None,
        };
    Some(Location::new(
        uri.clone(),
        map_declaration_range(source, result, range, selection)?,
    ))
}

fn map_declaration_range(
    source: &str,
    result: &VirtualTsResult,
    range: Range,
    selection: Range,
) -> Option<Range> {
    let offset = |position: tower_lsp::lsp_types::Position| {
        LineBreaks::Lsp.position_to_offset(&result.code, position.line, position.character)
    };
    let start = offset(range.start)?;
    let end = offset(range.end)?;
    let selection_start = offset(selection.start)?;
    let selection_end = offset(selection.end)?;
    if !(start < selection_start && selection_start < selection_end && selection_end <= end) {
        return None;
    }
    let pre = |offset: usize| result.import_source_map.get_original_offset(offset as u32) as usize;
    let post = |offset: usize| result.import_source_map.get_virtual_offset(offset as u32) as usize;
    let (start_pre, end_pre) = (pre(start), pre(end));
    // Do not replace a mapped authored start, or cross any other authored row.
    let row = result
        .source_mappings
        .iter()
        .filter(|row| {
            row.sub_spans.is_empty()
                && start_pre < row.gen_range.start
                && row.gen_range.start <= pre(selection_start)
                && end_pre <= row.gen_range.end
                && row.gen_range.len() == row.src_range.len()
                && result
                    .code
                    .get(post(row.gen_range.start)..post(row.gen_range.end))
                    .zip(source.get(row.src_range.clone()))
                    .is_some_and(|(generated, authored)| generated == authored)
        })
        .min_by_key(|row| row.gen_range.start)?;
    if result
        .source_mappings
        .iter()
        .any(|other| other.gen_range.start < row.gen_range.start && start_pre < other.gen_range.end)
    {
        return None;
    }
    let owned_start = post(row.gen_range.start);
    if !only_trivia(result.code.get(start..owned_start)?) {
        return None;
    }
    let (line, character) = LineBreaks::Lsp.offset_to_position(&result.code, owned_start);
    super::mapping::map_virtual_result_lsp_range_to_source(
        source,
        result,
        &vize_canon::LspRange {
            start: vize_canon::LspPosition { line, character },
            end: vize_canon::LspPosition {
                line: range.end.line,
                character: range.end.character,
            },
        },
    )
}

// Inspect only the unmapped prefix, without parsing or walking the script again.
fn only_trivia(mut text: &str) -> bool {
    loop {
        text = text.trim_start_matches(|ch| {
            matches!(ch, ' ' | TAB | VT | FF | CR | LF)
                || is_irregular_whitespace(ch)
                || is_irregular_line_terminator(ch)
        });
        if text.is_empty() {
            return true;
        }
        if let Some(comment) = text.strip_prefix("//") {
            let Some(end) = comment.find(['\r', '\n', '\u{2028}', '\u{2029}']) else {
                return false;
            };
            text = comment.get(end..).unwrap_or_default();
        } else if let Some(comment) = text.strip_prefix("/*") {
            let Some(end) = comment.find("*/") else {
                return false;
            };
            text = comment.get(end + 2..).unwrap_or_default();
        } else {
            return false;
        }
    }
}

#[cfg(test)]
mod tests;
