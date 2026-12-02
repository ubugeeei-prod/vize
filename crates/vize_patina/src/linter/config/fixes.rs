//! Shared application of diagnostic edits to the exact source of one lint pass.

use super::LintResult;
use vize_l0::{SourceRoot, Span, String};
use vize_l1::edit::VersionedSource;

impl LintResult {
    /// Apply usable fixes in diagnostic order to the source this result linted.
    ///
    /// Invalid UTF-8 ranges are dropped. Overlapping edits keep the first in
    /// `(start, end)` order; equal-position insertions keep diagnostic order.
    /// The caller must pass the same snapshot it linted. Editor hosts should
    /// instead retain their own document key/version and publish an `EditSet`.
    #[inline]
    pub fn apply_fixes(&self, source: &str) -> Option<String> {
        if self.diagnostics.is_empty() {
            return None;
        }
        let mut fixes = self
            .diagnostics
            .iter()
            .filter_map(|diagnostic| diagnostic.fix.as_ref());
        let first = fixes.next()?;
        // CLI and native API callers apply synchronously within one lint pass.
        // The borrowed source is their snapshot; it cannot change during this call.
        let snapshot = VersionedSource::new((), 0, SourceRoot::new(source).ok()?);
        let edits = core::iter::once(first)
            .chain(fixes)
            .flat_map(|fix| &fix.edits)
            .map(|edit| (Span::new(edit.start, edit.end), edit.new_text.as_str()));
        let selected = snapshot.select_edits(edits).ok()??;
        selected.as_edit_set().apply(snapshot).ok()
    }
}

#[cfg(test)]
mod tests;
