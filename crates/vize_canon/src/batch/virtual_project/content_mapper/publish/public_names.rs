//! Publish helper names with one text copy and one visit per coordinate.

use std::ops::Range;

use vize_l0::String as CompactString;

use super::{PUBLIC_DIAGNOSTIC_HELPERS, reference_type_directive_ranges};
use crate::batch::virtual_project::vue_codegen::generic_attribute::GenericCopies;
use crate::virtual_ts::diagnostic_ownership::DiagnosticOwnershipCollector;
use crate::virtual_ts::{VizeMapping, VizeSemanticLink};

struct Edit {
    range: Range<usize>,
    display: &'static str,
    /// Total growth through this edit, in original text order.
    growth: usize,
}

struct Replacements(Vec<Edit>);

impl Replacements {
    fn find(code: &str, mappings: &[VizeMapping]) -> Self {
        let mut authored = mappings
            .iter()
            .map(|mapping| mapping.gen_range.clone())
            .collect::<Vec<_>>();
        authored.extend(reference_type_directive_ranges(code));
        authored.sort_unstable_by_key(|range| range.start);
        let mut merged: Vec<Range<usize>> = Vec::new();
        for range in authored {
            if let Some(last) = merged.last_mut()
                && range.start <= last.end
            {
                last.end = last.end.max(range.end);
            } else {
                merged.push(range);
            }
        }
        let mut edits = Vec::new();
        for (internal, display) in PUBLIC_DIAGNOSTIC_HELPERS {
            debug_assert!(display.len() > internal.len());
            for start in memchr::memmem::find_iter(code.as_bytes(), internal) {
                let range = start..start + internal.len();
                let next = merged.partition_point(|authored| authored.end <= range.start);
                if merged.get(next).is_some_and(|authored| {
                    range.start < authored.end && authored.start < range.end
                }) {
                    continue;
                }
                edits.push(Edit {
                    range,
                    display,
                    growth: 0,
                });
            }
        }
        edits.sort_unstable_by_key(|edit| edit.range.start);
        let mut growth = 0;
        for edit in &mut edits {
            growth += edit.display.len() - edit.range.len();
            edit.growth = growth;
        }
        Self(edits)
    }

    fn growth_at(&self, at: usize) -> usize {
        let count = self.0.partition_point(|edit| edit.range.end <= at);
        count
            .checked_sub(1)
            .and_then(|last| self.0.get(last))
            .map_or(0, |edit| edit.growth)
    }

    /// The old edit grew an endpoint exactly when it was at or beyond the
    /// replaced name's end. A row loses its ownership proof exactly when a
    /// replacement end lies strictly after its start and at or before its end.
    fn remap(&self, range: &Range<usize>) -> (Range<usize>, bool) {
        let start = self.growth_at(range.start);
        let end = self.growth_at(range.end);
        (range.start + start..range.end + end, start == end)
    }

    fn rewrite(&self, code: &mut CompactString) {
        // A lone replacement already copies the tail at most once. Keep
        // its existing allocation rather than allocate a second whole module.
        if let [edit] = self.0.as_slice() {
            code.replace_range(edit.range.clone(), edit.display);
            return;
        }
        let (Some(first), Some(last)) = (self.0.first(), self.0.last()) else {
            return;
        };
        // Names usually occupy only the imports or helper declarations near
        // the start. Copy that interval and move the untouched tail once,
        // keeping the module's allocation rather than duplicating its body.
        let interval = first.range.start..last.range.end;
        let mut rewritten = CompactString::with_capacity(interval.len() + last.growth);
        let mut copied = interval.start;
        for edit in &self.0 {
            rewritten.push_str(code.get(copied..edit.range.start).unwrap_or_default());
            rewritten.push_str(edit.display);
            copied = edit.range.end;
        }
        code.replace_range(interval, &rewritten);
    }
}

pub(super) fn publicize_generated_diagnostic_helpers(
    code: &mut CompactString,
    mappings: &mut [VizeMapping],
    semantic_links: &mut [VizeSemanticLink],
    prop_default_key_links: &mut [VizeSemanticLink],
    generic_copies: Option<&mut GenericCopies>,
    diagnostic_ownership: Option<&DiagnosticOwnershipCollector>,
) {
    if PUBLIC_DIAGNOSTIC_HELPERS
        .iter()
        .all(|(internal, _)| memchr::memmem::find(code.as_bytes(), internal.as_bytes()).is_none())
    {
        return;
    }
    let replacements = Replacements::find(code, mappings);
    if replacements.0.is_empty() {
        return;
    }
    replacements.rewrite(code);
    for mapping in mappings {
        mapping.gen_range = replacements.remap(&mapping.gen_range).0;
        for sub_span in &mut mapping.sub_spans {
            sub_span.gen_range = replacements.remap(&sub_span.gen_range).0;
        }
    }
    for link in semantic_links.iter_mut().chain(prop_default_key_links) {
        link.source_range = replacements.remap(&link.source_range).0;
        link.target_range = replacements.remap(&link.target_range).0;
    }
    if let Some(copies) = generic_copies {
        copies.note_generated_rewrite(|range| replacements.remap(range).0);
    }
    if let Some(collector) = diagnostic_ownership {
        collector
            .borrow_mut()
            .note_generated_rewrite(|range| replacements.remap(range));
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn prefix_growth_matches_sequential_edits_at_every_endpoint() {
        use super::super::shift_generated_range;
        use super::Replacements;
        use std::ops::Range;

        let code = "$ComponentCheckProps $PublicComponentAttrs $ComponentCheckProps";
        let replacements = Replacements::find(code, &[]);
        for start in 0..=code.len() + 1 {
            for end in start..=code.len() + 1 {
                let mut expected: Range<usize> = start..end;
                let mut exact = true;
                for edit in replacements.0.iter().rev() {
                    let before = expected.clone();
                    shift_generated_range(
                        &mut expected,
                        edit.range.start,
                        edit.range.end,
                        edit.display.len() - edit.range.len(),
                    );
                    exact &= before.start >= edit.range.end || before.end < edit.range.end;
                }
                assert_eq!(replacements.remap(&(start..end)), (expected, exact));
            }
        }
    }
}
