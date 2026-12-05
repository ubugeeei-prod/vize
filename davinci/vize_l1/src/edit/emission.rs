//! One emission kernel for immutable, checked and ordered edit entries.

use super::{EditError, SpanEdit, VersionedSource};
use vize_l0::{Span, String};

pub(super) trait Entry: Copy {
    fn span(&self) -> Span;
    fn replacement(&self) -> &str;
}

impl<K: Copy> Entry for SpanEdit<'_, '_, K> {
    #[inline(always)]
    fn span(&self) -> Span {
        self.span
    }
    #[inline(always)]
    fn replacement(&self) -> &str {
        self.replacement
    }
}

// A selected batch retains its actual snapshot once. These private entries
// are constructed only by the shared, range-checking selection kernel.
#[cfg(any(test, feature = "diagnostic-edit-selection"))]
#[derive(Clone, Copy)]
pub(super) struct Replacement<'replacement> {
    pub(super) span: Span,
    pub(super) replacement: &'replacement str,
}

#[cfg(any(test, feature = "diagnostic-edit-selection"))]
impl Entry for Replacement<'_> {
    #[inline(always)]
    fn span(&self) -> Span {
        self.span
    }
    #[inline(always)]
    fn replacement(&self) -> &str {
        self.replacement
    }
}

// Both callers check the actual current host before entering this private
// kernel. Entries are immutable, range-checked, ordered and nonoverlapping.
#[inline(always)]
pub(super) fn emit<K: Copy + Eq, E: Entry>(
    snapshot: VersionedSource<'_, K>,
    edits: &[E],
    output_len: usize,
    single_byte: Option<bool>,
) -> Result<String, EditError> {
    let frame = Emission {
        source: snapshot.root.source(),
        edits,
        output_len,
    };
    let inline_capacity = String::default().capacity();
    if frame.edits.len() <= 2 && frame.replacements_stay_inline(inline_capacity)
        || frame.edits.len() > 2 && single_byte.unwrap_or_else(|| frame.single_byte_replacements())
    {
        frame.emit_replacements(inline_capacity)
    } else {
        frame.emit_general()
    }
}

struct Emission<'edits, 'source, E> {
    source: &'source str,
    edits: &'edits [E],
    output_len: usize,
}

impl<E: Entry> Emission<'_, '_, E> {
    // Either every intermediate result fits inline, or every replacement
    // preserves its byte length. After source construction no edit can allocate.
    #[inline(always)]
    fn emit_replacements(self, inline_capacity: usize) -> Result<String, EditError> {
        // The pinned safe constructor cannot allocate within its actual default
        // inline capacity. Keep fallible construction for every heap-sized source.
        let mut output = if self.source.len() <= inline_capacity {
            String::new(self.source)
        } else {
            String::try_new(self.source).map_err(|_| EditError::AllocationFailed)?
        };
        for edit in self.edits.iter().rev() {
            let span = edit.span();
            output.replace_range(span.start as usize..span.end as usize, edit.replacement());
        }
        Ok(output)
    }

    #[inline(always)]
    fn single_byte_replacements(&self) -> bool {
        for edit in self.edits {
            let span = edit.span();
            if span.end - span.start != 1 || edit.replacement().len() != 1 {
                return false;
            }
        }
        true
    }

    // Keep long/Unicode/full-source rewrites on the same one-pass emission.
    #[inline]
    fn emit_general(self) -> Result<String, EditError> {
        let mut output =
            String::try_with_capacity(self.output_len).map_err(|_| EditError::AllocationFailed)?;
        let mut cursor = 0usize;
        for edit in self.edits {
            let span = edit.span();
            let unchanged = self
                .source
                .get(cursor..span.start as usize)
                .ok_or(EditError::InvalidRange)?;
            output.push_str(unchanged);
            output.push_str(edit.replacement());
            cursor = span.end as usize;
        }
        output.push_str(self.source.get(cursor..).ok_or(EditError::InvalidRange)?);
        Ok(output)
    }

    #[inline(always)]
    fn replacements_stay_inline(&self, capacity: usize) -> bool {
        let source_len = self.source.len();
        if source_len > capacity || self.output_len > capacity {
            return false;
        }
        let mut len = source_len;
        for edit in self.edits.iter().rev() {
            let span = edit.span();
            let Some(after_remove) = len.checked_sub((span.end - span.start) as usize) else {
                return false;
            };
            let Some(after_add) = after_remove.checked_add(edit.replacement().len()) else {
                return false;
            };
            if after_add > capacity {
                return false;
            }
            len = after_add;
        }
        true
    }
}
