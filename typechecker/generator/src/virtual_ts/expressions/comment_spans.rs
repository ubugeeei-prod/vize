//! Authored positions preserved across comment elision.

use vize_semantic::drawer::strip_js_comments_with_offsets;

use crate::virtual_ts::types::VizeSubSpan;

/// Sub-spans for `emitted`, the stripped text of authored `source` written at
/// `generated_start`. Empty when nothing was stripped or `emitted` is not a
/// verbatim slice of the stripped text.
pub(super) fn stripped_comment_sub_spans(
    source: &str,
    source_start: usize,
    emitted: &str,
    generated_start: usize,
    require_entire_value: bool,
) -> Vec<VizeSubSpan> {
    let (stripped, Some(offsets)) = strip_js_comments_with_offsets(source) else {
        return Vec::new();
    };
    let Some(offsets) = (!emitted.is_empty())
        .then(|| {
            if require_entire_value {
                (stripped == emitted).then_some(0)
            } else {
                stripped.find(emitted)
            }
        })
        .flatten()
        .and_then(|at| offsets.get(at..at + emitted.len()))
    else {
        return Vec::new();
    };
    let mut spans = Vec::new();
    // (emitted index, first authored offset, last authored offset)
    let mut run: Option<(usize, u32, u32)> = None;
    let mut flush = |run: Option<(usize, u32, u32)>| {
        if let Some((index, first, last)) = run {
            let (first, last) = (first as usize, last as usize);
            spans.push(VizeSubSpan {
                gen_range: generated_start + index..generated_start + index + (last - first + 1),
                src_range: source_start + first..source_start + last + 1,
            });
        }
    };
    for (index, &offset) in offsets.iter().enumerate() {
        match run.as_mut() {
            Some((_, _, last)) if offset != u32::MAX && offset == *last + 1 => *last = offset,
            _ => {
                flush(run.take());
                run = (offset != u32::MAX).then_some((index, offset, offset));
            }
        }
    }
    flush(run);
    // A comment after the last code (`value // @ts-ignore`) moves nothing:
    // the whole-expression mapping is already exact.
    let shifted = spans
        .iter()
        .any(|span| span.gen_range.start - generated_start != span.src_range.start - source_start);
    if shifted { spans } else { Vec::new() }
}
