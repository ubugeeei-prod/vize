//! Decoded identities that cannot be recovered by slicing their authored span.

use alloc::vec::Vec;
use vize_shared_lib::{Span, String};

/// Ordinary identifiers need no additional storage. Escaped names are copied
/// directly from the original parser's atom, never decoded by a second lexer.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(in crate::framework::vue) struct Names(Vec<(Span, String)>);

impl Names {
    #[inline]
    pub(in crate::framework::vue) fn record(&mut self, span: Span, name: &str) {
        if usize::try_from(span.end - span.start).ok() != Some(name.len()) {
            self.record_escaped(span, name);
        }
    }

    #[cold]
    #[inline(never)]
    fn record_escaped(&mut self, span: Span, name: &str) {
        self.0.push((span, name.into()));
    }

    #[inline]
    pub(in crate::framework::vue) fn decoded(&self, span: Span) -> Option<&str> {
        if self.0.is_empty() {
            None
        } else {
            self.find_escaped(span)
        }
    }

    #[cold]
    #[inline(never)]
    fn find_escaped(&self, span: Span) -> Option<&str> {
        self.0
            .binary_search_by_key(&(span.start, span.end), |(span, _)| (span.start, span.end))
            .ok()
            .and_then(|index| self.0.get(index))
            .map(|(_, name)| name.as_str())
    }

    #[inline]
    pub(in crate::framework::vue) fn finish(&mut self) {
        if self.0.len() > 1 {
            self.finish_escaped();
        }
    }

    #[cold]
    #[inline(never)]
    fn finish_escaped(&mut self) {
        self.0
            .sort_unstable_by_key(|(span, _)| (span.start, span.end));
        self.0.dedup_by_key(|(span, _)| *span);
    }

    pub(in crate::framework::vue) fn len(&self) -> usize {
        self.0.len()
    }

    pub(in crate::framework::vue) fn truncate(&mut self, len: usize) {
        self.0.truncate(len);
    }
}
