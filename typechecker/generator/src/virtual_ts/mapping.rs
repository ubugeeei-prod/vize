//! The one projection mapping model (P4-5a, charter #14).
//!
//! [`ProjectionMapping`] is the span-link container every virtual-language
//! projection hands to its consumers: Corsa/tsgo diagnostics, the
//! content-mapper protocol and Maestro's editor features. It absorbed Canon's
//! retired `source_map` module and Maestro's retired virtual-code source map
//! (both deleted in P4-5a); its rows are the [`VizeMapping`]
//! span links the generators emit, with [`ProjectionMeta`] carrying the
//! per-row feature flags and construct kind those two models used to own.
//!
//! Both the language server and the batch type checker must place a
//! diagnostic on the same authored bytes, so the sub-span-aware offset
//! arithmetic lives here and is consumed by both paths.

mod document;
mod model;
mod rows;

pub(crate) use document::publish_virtual_ts;
pub use document::virtual_ts_document;
pub use model::ProjectionMapping;
pub use rows::{
    ProjectionFeatures, ProjectionMeta, ProjectionRow, ProjectionSpanKind, VizeMapping, VizeSubSpan,
};

/// Returns the narrowest mapping whose generated range contains `offset`.
pub fn mapping_for_generated_offset(
    mappings: &[VizeMapping],
    offset: usize,
) -> Option<&VizeMapping> {
    mappings
        .iter()
        .filter(|mapping| mapping.gen_range.contains(&offset))
        .min_by_key(|mapping| {
            mapping
                .gen_range
                .end
                .saturating_sub(mapping.gen_range.start)
        })
}

/// Returns the mapping that should resolve a diagnostic end offset.
///
/// Reuses the start mapping while the end stays inside it so one diagnostic
/// cannot straddle two unrelated source ranges.
pub fn mapping_for_end_offset<'a>(
    mappings: &'a [VizeMapping],
    start_mapping: &'a VizeMapping,
    end_offset: usize,
) -> Option<&'a VizeMapping> {
    if end_offset > start_mapping.gen_range.start && end_offset <= start_mapping.gen_range.end {
        Some(start_mapping)
    } else {
        mapping_for_generated_offset(mappings, end_offset)
    }
}

/// Maps one generated offset into authored source through `mapping`.
///
/// An exact-expression sub-span wins over the enclosing mapping, and both
/// paths clamp to the authored range so synthetic generated text (helper
/// names, punctuation) can never push a diagnostic past the authored bytes.
#[inline]
pub fn map_generated_offset_to_source(mapping: &VizeMapping, generated_offset: usize) -> usize {
    map_generated_position_to_source(mapping, generated_offset, false)
}

/// Map the closed end of a generated range to its authored endpoint.
///
/// A canonicalized property name can have a different byte length from its
/// authored spelling. Its declared end still owns the complete authored token.
#[inline]
pub fn map_generated_end_offset_to_source(mapping: &VizeMapping, generated_offset: usize) -> usize {
    map_generated_position_to_source(mapping, generated_offset, true)
}

#[inline]
fn map_generated_position_to_source(
    mapping: &VizeMapping,
    generated_offset: usize,
    prefer_end: bool,
) -> usize {
    if let Some(span) = mapping.sub_spans.iter().find(|span| {
        generated_offset >= span.gen_range.start && generated_offset <= span.gen_range.end
    }) {
        if prefer_end && generated_offset == span.gen_range.end {
            return span.src_range.end;
        }
        let generated_relative = generated_offset.saturating_sub(span.gen_range.start);
        let source_len = span.src_range.end.saturating_sub(span.src_range.start);
        return span
            .src_range
            .start
            .saturating_add(generated_relative.min(source_len));
    }

    if prefer_end && generated_offset >= mapping.gen_range.end {
        return mapping.src_range.end;
    }
    let generated_relative = generated_offset.saturating_sub(mapping.gen_range.start);
    let source_len = mapping
        .src_range
        .end
        .saturating_sub(mapping.src_range.start);
    mapping
        .src_range
        .start
        .saturating_add(generated_relative.min(source_len))
}

/// Maps a generated diagnostic range into authored source offsets.
///
/// Returns `None` when no mapping covers the start offset. A zero-width
/// missing-token caret exactly at a row end belongs to the preceding authored
/// token. The end offset is resolved through [`mapping_for_end_offset`] and
/// never collapses below one authored byte.
pub fn map_generated_range_to_source(
    mappings: &[VizeMapping],
    start_offset: usize,
    end_offset: usize,
) -> Option<(usize, usize)> {
    let start_mapping = mapping_for_generated_offset(mappings, start_offset).or_else(|| {
        // TypeScript reports missing tokens as a zero-width caret after the
        // last authored byte. Script-line mappings are half-open and exclude
        // their generated newline, so that caret is exactly at the row end.
        // Keep ordinary offset/navigation lookup half-open; only diagnostics
        // may fall back to the narrowest row ending at the caret.
        (start_offset == end_offset).then(|| {
            mappings
                .iter()
                .filter(|mapping| {
                    !mapping.gen_range.is_empty()
                        && !mapping.src_range.is_empty()
                        && mapping.gen_range.end == start_offset
                })
                .min_by_key(|mapping| mapping.gen_range.len())
        })?
    })?;
    // Strict v-model emits both the binding and a synthetic `value`
    // token for the same authored name. When a diagnostic covers the
    // entire alias, its exact-width sibling establishes the full range.
    // Single links (e.g. camelized directives) retain byte affinity.
    if start_offset < end_offset
        && start_mapping.sub_spans.len() >= 2
        && let Some(alias) = start_mapping.sub_spans.iter().find(|span| {
            span.gen_range == (start_offset..end_offset)
                && span.gen_range.len() < span.src_range.len()
        })
        && start_mapping.sub_spans.iter().any(|span| {
            span.src_range == alias.src_range && span.gen_range.len() == span.src_range.len()
        })
    {
        return Some((alias.src_range.start, alias.src_range.end));
    }
    let at_row_end = start_offset == end_offset && start_offset == start_mapping.gen_range.end;
    let src_start = if at_row_end {
        // Diagnostic ranges intentionally cover at least one authored byte.
        // Highlight the token immediately before the missing-token caret
        // instead of escaping past the row (and possibly past EOF).
        start_mapping.src_range.end.saturating_sub(1)
    } else {
        map_generated_offset_to_source(start_mapping, start_offset)
    };
    let src_end = mapping_for_end_offset(mappings, start_mapping, end_offset)
        .map(|mapping| map_generated_offset_to_source(mapping, end_offset))
        .unwrap_or_else(|| {
            let generated_len = end_offset.saturating_sub(start_offset);
            src_start
                .saturating_add(generated_len)
                .min(start_mapping.src_range.end)
        })
        .max(src_start.saturating_add(1));
    Some((src_start, src_end))
}

#[cfg(test)]
mod tests;
