//! Carry decoded attribute boundaries through the exact event rewrite.
use super::ScopeMappings;
use crate::virtual_ts::{expressions::BindingRewrite, types::VizeMapping};
use std::ops::Range;
use vize_semantic::drawer::AuthoredSourceOffsets;

pub(super) fn append(
    mappings: &mut ScopeMappings<'_>,
    rewrite: &BindingRewrite,
    generated: usize,
    source_start: usize,
    authored: Option<&str>,
    decoded: &str,
) {
    let offsets = authored
        .filter(|source| *source != decoded)
        .map(AuthoredSourceOffsets::attribute);
    let source_range = |range: &Range<usize>| {
        let translate = |offset: usize| {
            source_start
                + offsets
                    .as_ref()
                    .map_or(offset, |map| map.offset(offset as u32) as usize)
        };
        translate(range.start)..translate(range.end)
    };
    for segment in &rewrite.segments {
        let source = source_range(&segment.source);
        let generated_range =
            generated + segment.generated.start..generated + segment.generated.end;
        if source.len() == generated_range.len() || offsets.is_none() {
            mappings.push(VizeMapping::new(generated_range, source));
        } else {
            // A decoded entity expands the authored width. Partition at the
            // expansion, keeping every following byte at its own source offset.
            let mut begin = segment.source.start;
            let mut previous = source_range(&(begin..begin)).start;
            for end in begin + 1..=segment.source.end {
                let next = source_range(&(end..end)).start;
                if next != previous + 1 {
                    if begin < end - 1 {
                        append_run(
                            mappings,
                            &segment.source,
                            begin..end - 1,
                            generated_range.start,
                            &source_range,
                        );
                    }
                    if next > previous {
                        append_run(
                            mappings,
                            &segment.source,
                            end - 1..end,
                            generated_range.start,
                            &source_range,
                        );
                    }
                    begin = end;
                }
                previous = next;
            }
            if begin < segment.source.end {
                append_run(
                    mappings,
                    &segment.source,
                    begin..segment.source.end,
                    generated_range.start,
                    &source_range,
                );
            }
        }
    }
    for anchor in &rewrite.diagnostic_prefixes {
        mappings.diagnostics.push(VizeMapping::new(
            generated + anchor.generated.start..generated + anchor.generated.end,
            source_range(&anchor.source),
        ));
    }
}

fn append_run(
    mappings: &mut ScopeMappings<'_>,
    segment: &Range<usize>,
    run: Range<usize>,
    generated: usize,
    source_range: &impl Fn(&Range<usize>) -> Range<usize>,
) {
    mappings.push(VizeMapping::new(
        generated + run.start - segment.start..generated + run.end - segment.start,
        source_range(&run),
    ));
}
