//! Decoded identities that cannot be recovered by slicing their authored span.

use vize_l0::{Span, String, ThinVec};

/// Ordinary identifiers keep a one-word empty table and allocate nothing.
/// Escaped names are copied
/// directly from the original parser's atom, never decoded by a second lexer.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub(in crate::framework::vue) struct Names(ThinVec<(Span, String)>);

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordinary_names_keep_one_word_and_no_decoded_rows() {
        assert_eq!(core::mem::size_of::<Names>(), core::mem::size_of::<usize>());
        let mut names = Names::default();
        names.record(Span::new(10, 15), "plain");
        names.finish();
        assert_eq!(names.len(), 0);
        assert_eq!(names.decoded(Span::new(10, 15)), None);
    }

    #[test]
    fn decoded_rows_keep_sort_clone_and_rollback_identity() {
        let mut names = Names::default();
        names.record(Span::new(20, 26), "a");
        names.record(Span::new(2, 14), "日本");
        names.record(Span::new(20, 26), "a");
        names.finish();
        assert_eq!(names.len(), 2);
        assert_eq!(names.decoded(Span::new(2, 14)), Some("日本"));
        assert_eq!(names.decoded(Span::new(20, 26)), Some("a"));
        let copy = names.clone();
        names.truncate(0);
        assert_eq!(names.len(), 0);
        assert_eq!(names.decoded(Span::new(2, 14)), None);
        assert_eq!(copy.decoded(Span::new(2, 14)), Some("日本"));
        names.record(Span::new(30, 36), "b");
        let checkpoint = names.len();
        names.record(Span::new(40, 46), "c");
        names.truncate(checkpoint);
        names.finish();
        assert_eq!(names.decoded(Span::new(30, 36)), Some("b"));
        assert_eq!(names.decoded(Span::new(40, 46)), None);
    }
}
