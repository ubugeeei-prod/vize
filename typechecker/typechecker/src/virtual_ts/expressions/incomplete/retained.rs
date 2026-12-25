//! Where a repaired value keeps its authored bytes.
//!
//! The kept bytes sit at one offset of the generated text (after the `any`
//! grouping) and at another of the authored value (after trimmed whitespace,
//! regrouped delimiters or a stripped comment). Emitters map a repaired value
//! onto its complete authored value. Once the template is generated, the rows
//! of the values it repaired are narrowed to the bytes both sides share, so
//! emitting a valid value does no work for this.

use super::{IsolatedExpression, isolate_incomplete_expression, repair_incomplete};
use crate::virtual_ts::VizeMapping;
use std::cell::{Cell, RefCell};
use std::ops::Range;
use vize_carton::String;
use vize_semantic::drawer::{strip_js_comments, strip_js_comments_with_offsets};

/// One repaired value's generated text and the bytes it kept.
#[derive(PartialEq, Eq)]
struct RetainedValue {
    text: String,
    start: usize,
    end: usize,
    authored: usize,
}

thread_local! {
    /// Generation is synchronous per thread. The flag is the only state a
    /// generation without a repair reads.
    static PENDING: Cell<bool> = const { Cell::new(false) };
    static RETAINED: RefCell<Vec<RetainedValue>> = const { RefCell::new(Vec::new()) };
}

/// Note a repair whose rows [`align_retained_values`] narrows.
#[cold]
pub(super) fn note(text: &str, start: usize, len: usize, authored: usize) {
    let value = RetainedValue {
        text: String::from(text),
        start,
        end: start + len,
        authored,
    };
    PENDING.set(true);
    RETAINED.with_borrow_mut(|values| {
        if !values.contains(&value) {
            values.push(value);
        }
    });
}

/// Narrow the rows of the values repaired since the last call.
pub(crate) fn align_retained_values(
    ts: &str,
    rows: [&mut Vec<VizeMapping>; 2],
    template: Option<&str>,
    template_offset: u32,
) {
    if PENDING.get() {
        align_pending(ts, rows, template, template_offset);
    }
}

#[cold]
fn align_pending(
    ts: &str,
    rows: [&mut Vec<VizeMapping>; 2],
    template: Option<&str>,
    template_offset: u32,
) {
    let values = RETAINED.take();
    for row in rows.into_iter().flatten() {
        let source = |range: &Range<usize>| {
            let offset = template_offset as usize;
            template?.get(range.start.checked_sub(offset)?..range.end.checked_sub(offset)?)
        };
        align_span(ts, &values, source, &mut row.gen_range, &mut row.src_range);
        for span in &mut row.sub_spans {
            align_span(
                ts,
                &values,
                source,
                &mut span.gen_range,
                &mut span.src_range,
            );
        }
    }
    // Recognizing a repaired value repeats its repair.
    RETAINED.with_borrow_mut(Vec::clear);
    PENDING.set(false);
}

fn align_span<'s>(
    ts: &str,
    values: &[RetainedValue],
    source: impl Fn(&Range<usize>) -> Option<&'s str>,
    generated: &mut Range<usize>,
    authored: &mut Range<usize>,
) {
    let Some(text) = ts.get(generated.clone()) else {
        return;
    };
    for value in values {
        let head = value.text.get(..value.end).unwrap_or_default();
        let kept = head.get(value.start..).unwrap_or_default();
        if text.strip_prefix('[') == Some(head) {
            // A dynamic argument's row starts at its bracket. The grouping's
            // last byte takes the bracket's place.
            generated.start += value.start;
            return;
        }
        let repaired = value.start > 0 && (text == head || text == value.text.as_str());
        if !repaired && text != kept {
            continue;
        }
        let Some(value_text) = source(authored) else {
            if repaired {
                *generated = generated.start + value.start..generated.start + value.end;
            }
            return;
        };
        // A row of the same text can belong to a valid value.
        if !isolate_incomplete_expression(strip_js_comments(value_text).as_ref()).is_owned() {
            continue;
        }
        if repaired {
            *generated = generated.start + value.start..generated.start + value.end;
        }
        let offset = authored_offset(value_text, kept, value.authored);
        authored.start = (authored.start + offset).min(authored.end);
        return;
    }
}

/// Where `kept`, at `start` of the repaired text's source, starts in `value`,
/// the complete authored value. Bytes `value` does not contain there (a
/// fallback or a rewritten binding) stay owned by the whole value.
fn authored_offset(value: &str, kept: &str, start: usize) -> usize {
    let (stripped, offsets) = strip_js_comments_with_offsets(value);
    [(value, None), (stripped.as_ref(), offsets.as_deref())]
        .into_iter()
        .find_map(|(text, offsets)| {
            // A rewritten value was trimmed before its repair.
            let leading = text.len() - text.trim_start().len();
            let found = [start, leading + start].into_iter().find(|start| {
                text.get(*start..)
                    .is_some_and(|rest| rest.starts_with(kept))
            })?;
            match offsets {
                Some(offsets) => offsets
                    .get(found)
                    .filter(|offset| **offset != u32::MAX)
                    .map(|offset| *offset as usize),
                None => Some(found),
            }
        })
        .unwrap_or_default()
}

impl IsolatedExpression<'_> {
    /// The kept bytes' authored `(start, len)` in `source`, the value this
    /// isolates.
    #[cold]
    pub(crate) fn authored_bounds(&self, source: &str) -> (usize, usize) {
        let (_, len) = self.mapped_bounds();
        (authored_start(source), len)
    }

    /// The generated range and authored offset of kept bytes that belong to
    /// `value`, the last term of the repaired `guard`. A guard whose repair
    /// kept only its earlier terms has none.
    pub(crate) fn retained_within(
        &self,
        guard: &str,
        value: &str,
    ) -> Option<(Range<usize>, usize)> {
        let (start, len) = self.mapped_bounds();
        let generated = start..start + len;
        let Some(at) = guard.rfind(value) else {
            // A rewritten term has no verbatim bytes; the value owns them.
            return Some((generated, 0));
        };
        let start = authored_start(guard).checked_sub(at)?;
        value
            .get(start..)
            .is_some_and(|rest| rest.starts_with(self.mapped_str()))
            .then_some((generated, start))
    }
}

/// Where the repair of `source` keeps its first byte.
pub(super) fn authored_start(source: &str) -> usize {
    let leading = source.len() - source.trim_start().len();
    leading + repair_incomplete(source.trim()).authored_start
}
