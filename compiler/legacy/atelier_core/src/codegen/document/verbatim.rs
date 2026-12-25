//! Dense points only for genuine new authored-call verbatim emissions.

use super::{EmitDocument, SourceMapBuilder, SpanLink, composes, recorded_map};
use vize_shared_lib::{Span, String};

/// The caller records actual emitted slices in emission order. Validate their
/// current bytes and disjoint generated ranges before adding any points. Each
/// range already has its complete SpanLink; its start therefore needs no second
/// point. No other emitter runs inside a single literal gap emission.
pub(in crate::codegen) fn recorded_map_with_verbatim_gaps(
    doc: &EmitDocument,
    filename: &str,
    source: &str,
    gaps: &[(Span, Span)],
) -> Result<String, Span> {
    let mut previous_end = 0;
    for &(generated, authored) in gaps {
        let original = source
            .get(authored.start as usize..authored.end as usize)
            .ok_or(authored)?;
        let emitted = doc
            .as_str()
            .get(generated.start as usize..generated.end as usize)
            .ok_or(authored)?;
        if generated.start >= generated.end
            || authored.start >= authored.end
            || generated.start < previous_end
            || emitted != original
        {
            return Err(authored);
        }
        previous_end = generated.end;
    }
    if composes() {
        // The existing composer accepts a document. Enrich a private clone only
        // on this new mapped path; invoke the same callback exactly once. Keep
        // every original whole range/named link and its relative order intact.
        let mut composed = doc.clone();
        visit_points(source, gaps, |generated, authored| {
            composed.links.push(SpanLink {
                generated: Span::new(generated, generated),
                authored: Span::new(authored, authored),
                name: None,
                segment: true,
            });
        });
        // The composed-points consumer promises generated order. Stable sorting
        // preserves the original order of any existing links at equal offsets.
        composed.links.sort_by_key(|link| link.generated.start);
        Ok(recorded_map(&composed, filename, source))
    } else {
        let mut builder = SourceMapBuilder::new();
        doc.write_segments(&mut builder);
        visit_points(source, gaps, |generated, authored| {
            builder.add_raw(generated as usize, authored);
        });
        Ok(builder.finish_indexed(doc.as_str(), filename, source))
    }
}

fn visit_points(source: &str, gaps: &[(Span, Span)], mut emit: impl FnMut(u32, u32)) {
    for &(generated, authored) in gaps {
        // Bounds and exact bytes were validated above, before either sink runs.
        if let Some(text) = source.get(authored.start as usize..authored.end as usize) {
            for (offset, _) in text.char_indices().skip(1) {
                emit(
                    generated.start + offset as u32,
                    authored.start + offset as u32,
                );
            }
        }
    }
}
