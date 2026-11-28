//! Template links over [`Buf::code`].
//!
//! The emitter writes every template-derived token through one of these
//! methods. With [`NoLinks`] each is the plain append it replaces: the link
//! work sits behind `L::RECORDING`, a constant, so a render function emitted
//! without a map compiles to the code it did before links existed. With
//! [`Recorded`] the same calls keep the links the compatibility codegen's
//! document keeps for the same bytes.

use alloc::vec::Vec as StdVec;

use vize_l0::Span;

use super::Buf;
use crate::write::document::expression_links;
use crate::write::{LinkSink, NoLinks, Recorded, SpanLink};

/// A [`LinkSink`] the DOM emitter can also cut and re-place: a slot body
/// rendered away from where it prints carries its links with its text.
pub(in crate::targets::dom::artifact) trait DomLinks:
    LinkSink + Clone
{
    /// An authored range as the emitter hands it down to the write that
    /// links it: the range when recording, nothing at all otherwise, so a
    /// non-recording emit passes no argument for it.
    type At: Copy;

    /// The handed-down form of `span`, computed only when recording.
    fn at(span: impl FnOnce() -> Span) -> Self::At;

    /// No authored range.
    fn unauthored() -> Self::At;

    /// The range handed down, if any.
    fn span(at: Self::At) -> Option<Span>;

    /// Links recorded so far.
    fn mark(&self) -> usize;

    /// The links recorded from `mark` on, moved back by `base` generated
    /// bytes.
    fn split_off(&mut self, mark: usize, base: u32) -> Self;

    /// Move every generated offset through `map`.
    fn remap(&mut self, map: impl Fn(u32) -> u32);

    /// Append a link built by the caller, segment flag included.
    fn push(&mut self, link: SpanLink);

    /// Note that the emitted string `text` was generated from `authored`.
    /// The note is keyed by address, so `text` must not move before it is
    /// written (a short string lives inside its owner).
    fn note(&mut self, text: &str, authored: Span);

    /// The authored range noted for this very string, by address.
    fn noted(&self, text: &str) -> Option<Span>;

    /// Write static props without links (a keyed props object's merged
    /// segments); returns the previous setting.
    fn set_quiet_static(&mut self, quiet: bool) -> bool;

    /// Whether static props are written without links.
    fn quiet_static(&self) -> bool;
}

impl DomLinks for NoLinks {
    type At = ();

    #[inline(always)]
    fn at(_span: impl FnOnce() -> Span) {}

    #[inline(always)]
    fn unauthored() {}

    #[inline(always)]
    fn span((): ()) -> Option<Span> {
        None
    }

    #[inline(always)]
    fn mark(&self) -> usize {
        0
    }

    #[inline(always)]
    fn split_off(&mut self, _mark: usize, _base: u32) -> Self {
        Self
    }

    #[inline(always)]
    fn remap(&mut self, _map: impl Fn(u32) -> u32) {}

    #[inline(always)]
    fn push(&mut self, _link: SpanLink) {}

    #[inline(always)]
    fn note(&mut self, _text: &str, _authored: Span) {}

    #[inline(always)]
    fn noted(&self, _text: &str) -> Option<Span> {
        None
    }

    #[inline(always)]
    fn set_quiet_static(&mut self, _quiet: bool) -> bool {
        false
    }

    #[inline(always)]
    fn quiet_static(&self) -> bool {
        false
    }
}

/// The recording sink of the DOM emitter: the links, plus notes of the
/// authored ranges of emitted strings that travel to their write site by
/// value (a branch key, a loop key), looked up there by address.
#[derive(Debug, Default, Clone)]
pub(in crate::targets::dom::artifact) struct DomRecorded {
    links: Recorded,
    /// `(address, length, authored)` of each noted string.
    notes: StdVec<(usize, usize, Span)>,
    /// See [`DomLinks::set_quiet_static`].
    quiet_static: bool,
}

impl DomRecorded {
    #[inline]
    pub(in crate::targets::dom::artifact) fn into_recorded(self) -> Recorded {
        self.links
    }
}

impl LinkSink for DomRecorded {
    const RECORDING: bool = true;

    #[inline]
    fn record(&mut self, generated: Span, authored: Span, name: Option<&str>) {
        self.links.record(generated, authored, name);
    }

    #[inline]
    fn append(&mut self, other: Self, base: u32) {
        self.links.append(other.links, base);
        self.notes.extend(other.notes);
    }

    #[inline]
    fn into_document(self, text: vize_l0::String) -> crate::write::EmitDocument {
        self.links.into_document(text)
    }
}

impl DomLinks for DomRecorded {
    type At = Option<Span>;

    #[inline]
    fn at(span: impl FnOnce() -> Span) -> Option<Span> {
        Some(span())
    }

    #[inline]
    fn unauthored() -> Option<Span> {
        None
    }

    #[inline]
    fn span(at: Option<Span>) -> Option<Span> {
        at
    }

    #[inline]
    fn mark(&self) -> usize {
        self.links.links().len()
    }

    #[inline]
    fn split_off(&mut self, mark: usize, base: u32) -> Self {
        let mut split = Self::default();
        let tail: StdVec<SpanLink> = self.links.links_mut().split_off(mark);
        split
            .links
            .links_mut()
            .extend(tail.into_iter().map(|mut link| {
                link.generated = Span::new(
                    link.generated.start.saturating_sub(base),
                    link.generated.end.saturating_sub(base),
                );
                link
            }));
        split
    }

    #[inline]
    fn remap(&mut self, map: impl Fn(u32) -> u32) {
        for link in self.links.links_mut() {
            link.generated = Span::new(map(link.generated.start), map(link.generated.end));
        }
    }

    #[inline]
    fn push(&mut self, link: SpanLink) {
        self.links.links_mut().push(link);
    }

    #[inline]
    fn note(&mut self, text: &str, authored: Span) {
        self.notes
            .push((text.as_ptr() as usize, text.len(), authored));
    }

    #[inline]
    fn noted(&self, text: &str) -> Option<Span> {
        let address = (text.as_ptr() as usize, text.len());
        self.notes
            .iter()
            .rev()
            .find(|(at, len, _)| (*at, *len) == address)
            .map(|(_, _, authored)| *authored)
    }

    #[inline]
    fn set_quiet_static(&mut self, quiet: bool) -> bool {
        core::mem::replace(&mut self.quiet_static, quiet)
    }

    #[inline]
    fn quiet_static(&self) -> bool {
        self.quiet_static
    }
}

/// [`Buf`] plus the template links over its code, when `L` records. For
/// [`NoLinks`] it is the buffer itself: the sink is zero-sized and every
/// non-link method is the buffer's own, through `Deref`.
pub(in crate::targets::dom::artifact) struct LinkedBuf<L = NoLinks> {
    buf: Buf,
    links: L,
}

impl<L: Default> LinkedBuf<L> {
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn new(buf: Buf) -> Self {
        Self {
            buf,
            links: L::default(),
        }
    }
}

impl<L> LinkedBuf<L> {
    /// The buffer and the links over it.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn into_parts(self) -> (Buf, L) {
        (self.buf, self.links)
    }
}

impl<L> core::ops::Deref for LinkedBuf<L> {
    type Target = Buf;

    #[inline(always)]
    fn deref(&self) -> &Buf {
        &self.buf
    }
}

impl<L> core::ops::DerefMut for LinkedBuf<L> {
    #[inline(always)]
    fn deref_mut(&mut self) -> &mut Buf {
        &mut self.buf
    }
}

impl<L: DomLinks> LinkedBuf<L> {
    #[inline(always)]
    fn cursor(&self) -> u32 {
        u32::try_from(self.buf.code.len()).unwrap_or(u32::MAX)
    }

    #[inline(always)]
    fn record(&mut self, text: &str, authored: Span, name: Option<&str>) {
        if L::RECORDING {
            let start = self.cursor();
            let end = start.saturating_add(u32::try_from(text.len()).unwrap_or(u32::MAX));
            self.links.record(Span::new(start, end), authored, name);
        }
    }

    /// Anchor the next written byte at the authored byte `source`.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn anchor(&mut self, source: u32) {
        if L::RECORDING {
            let at = self.cursor();
            self.links
                .record(Span::new(at, at), Span::new(source, source), None);
        }
    }

    /// Append `text` generated from the authored unit starting at `source`.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn push_mapped(&mut self, text: &str, source: u32) {
        self.record(text, Span::new(source, source), None);
        self.buf.code.push_str(text);
    }

    /// Append `text` generated from the authored range `authored`.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn push_linked(&mut self, text: &str, authored: Span) {
        self.record(text, authored, None);
        self.buf.code.push_str(text);
    }

    /// Append `text` generated from `authored`, which spells symbol `name`.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn push_named(
        &mut self,
        text: &str,
        authored: Span,
        name: &str,
    ) {
        self.record(text, authored, Some(name));
        self.buf.code.push_str(text);
    }

    /// [`Self::push_linked`] from a handed-down range.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn push_linked_at(&mut self, text: &str, at: L::At) {
        match L::span(at) {
            Some(span) => self.push_linked(text, span),
            None => self.buf.code.push_str(text),
        }
    }

    /// Append an emitted expression authored at `span` of `source`, with its
    /// whole-expression and rewritten-identifier links.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn push_expression(
        &mut self,
        code: &str,
        span: Span,
        source: &str,
    ) {
        if L::RECORDING {
            self.record_expression(code, span, source);
        }
        self.buf.code.push_str(code);
    }

    #[cold]
    #[inline(never)]
    fn record_expression(&mut self, code: &str, span: Span, source: &str) {
        let base = self.cursor();
        for mut link in expression_links(code, span, source) {
            link.generated = Span::new(link.generated.start + base, link.generated.end + base);
            self.links.push(link);
        }
    }

    /// Expression links for bytes already written by the static cache writer.
    #[cold]
    #[inline(never)]
    pub(in crate::targets::dom::artifact) fn link_expression_at(
        &mut self,
        start: usize,
        code: &str,
        span: Span,
        source: &str,
    ) {
        let base = u32::try_from(start).unwrap_or(u32::MAX);
        for mut link in expression_links(code, span, source) {
            link.generated = Span::new(link.generated.start + base, link.generated.end + base);
            self.links.push(link);
        }
    }

    /// Link generated bytes already written to `authored`.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn link_at(
        &mut self,
        generated: Span,
        authored: Span,
        name: Option<&str>,
    ) {
        if L::RECORDING {
            self.links.record(generated, authored, name);
        }
    }

    /// Links recorded so far, for [`Self::split_links`].
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn link_mark(&self) -> usize {
        self.links.mark()
    }

    /// Cut the links recorded since `mark`, rebased onto generated byte
    /// `base`, as a piece that prints elsewhere.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn split_links(&mut self, mark: usize, base: usize) -> L {
        if L::RECORDING {
            self.links
                .split_off(mark, u32::try_from(base).unwrap_or(u32::MAX))
        } else {
            L::default()
        }
    }

    /// Append a piece cut by [`Self::split_links`] with its text.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn push_piece(&mut self, text: &str, links: &L) {
        if L::RECORDING {
            let base = self.cursor();
            self.links.append(links.clone(), base);
        }
        self.buf.code.push_str(text);
    }

    /// Move every link's generated offsets through `map`.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn remap_links(&mut self, map: impl Fn(u32) -> u32) {
        if L::RECORDING {
            self.links.remap(map);
        }
    }

    /// Note the authored range of a string written later, by address.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn note(&mut self, text: &str, authored: Span) {
        if L::RECORDING {
            self.links.note(text, authored);
        }
    }

    /// The authored range noted for `text`.
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn noted(&self, text: &str) -> Option<Span> {
        if L::RECORDING {
            self.links.noted(text)
        } else {
            None
        }
    }

    /// See [`DomLinks::set_quiet_static`].
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn set_quiet_static(&mut self, quiet: bool) -> bool {
        L::RECORDING && self.links.set_quiet_static(quiet)
    }

    /// See [`DomLinks::quiet_static`].
    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn quiet_static(&self) -> bool {
        L::RECORDING && self.links.quiet_static()
    }
}
