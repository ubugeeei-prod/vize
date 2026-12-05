//! The DOM emitter's recording sink.

use alloc::vec::Vec as StdVec;

use vize_l0::Span;

use super::links::DomLinks;
use crate::targets::dom::artifact::links::{ForSource, collect_loops, compose_loop_aliases};
use crate::write::{LinkSink, Recorded, SpanLink};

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
    /// Links only a map composed into a Vue file's carries (a setup-binding
    /// tag read, a `v-for` alias), each with the count of ordinary links
    /// recorded before it, so the two merge back in emission order.
    composed: StdVec<(usize, SpanLink)>,
    /// The template's loops, whose aliases link once the code is written.
    loops: StdVec<ForSource>,
}

impl DomRecorded {
    /// The ordinary links, and the composed-only links with their places,
    /// over the finished render `code` of the template `source`.
    #[inline]
    pub(in crate::targets::dom::artifact) fn into_parts(
        mut self,
        source: &str,
        code: &str,
    ) -> (Recorded, StdVec<(usize, SpanLink)>) {
        compose_loop_aliases(
            source,
            code,
            self.links.links(),
            &mut self.loops,
            &mut self.composed,
        );
        (self.links, self.composed)
    }

    /// Note the template's loops before the render function is written.
    #[inline]
    pub(in crate::targets::dom::artifact) fn collect_loops(
        &mut self,
        source: &str,
        root: &vize_l2::op::Region<'_>,
    ) {
        collect_loops(source, root, &mut self.loops);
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
        let place = self.links.links().len();
        self.links.append(other.links, base);
        self.notes.extend(other.notes);
        self.composed.extend(
            other
                .composed
                .into_iter()
                .map(|(at, link)| (place + at, shifted(link, |offset| offset + base))),
        );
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
    fn mark(&self) -> (usize, usize) {
        (self.links.links().len(), self.composed.len())
    }

    #[inline]
    fn split_off(&mut self, (mark, composed): (usize, usize), base: u32) -> Self {
        let mut split = Self::default();
        let tail: StdVec<SpanLink> = self.links.links_mut().split_off(mark);
        split.links.links_mut().extend(
            tail.into_iter()
                .map(|link| shifted(link, |offset| offset.saturating_sub(base))),
        );
        // By count, not by place: a composed link recorded just before the
        // cut shares its place with the first link after it.
        split.composed.extend(
            self.composed
                .split_off(composed)
                .into_iter()
                .map(|(at, link)| {
                    (
                        at.saturating_sub(mark),
                        shifted(link, |offset| offset.saturating_sub(base)),
                    )
                }),
        );
        split
    }

    #[inline]
    fn remap(&mut self, map: impl Fn(u32) -> u32) {
        for link in self.links.links_mut() {
            link.generated = Span::new(map(link.generated.start), map(link.generated.end));
        }
        for (_, link) in &mut self.composed {
            link.generated = Span::new(map(link.generated.start), map(link.generated.end));
        }
    }

    #[inline]
    fn push_composed(&mut self, link: SpanLink) {
        self.composed.push((self.links.links().len(), link));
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

/// `link` with its generated offsets moved through `map`.
#[inline]
fn shifted(mut link: SpanLink, map: impl Fn(u32) -> u32) -> SpanLink {
    link.generated = Span::new(map(link.generated.start), map(link.generated.end));
    link
}

/// The partial module map's token-only sink. Its policy is a type constant;
/// the ordinary recording sink retains its original state and operations.
#[derive(Debug, Default, Clone)]
#[repr(transparent)]
pub(in crate::targets::dom::artifact) struct AuthoredRecorded(DomRecorded);

impl AuthoredRecorded {
    pub(in crate::targets::dom::artifact) fn into_parts(
        self,
    ) -> (Recorded, StdVec<(usize, SpanLink)>) {
        (self.0.links, self.0.composed)
    }
}

impl LinkSink for AuthoredRecorded {
    const RECORDING: bool = true;

    #[inline]
    fn record(&mut self, generated: Span, authored: Span, name: Option<&str>) {
        self.0.record(generated, authored, name);
    }

    #[inline]
    fn append(&mut self, other: Self, base: u32) {
        self.0.append(other.0, base);
    }

    #[inline]
    fn into_document(self, text: vize_l0::String) -> crate::write::EmitDocument {
        self.0.into_document(text)
    }
}

impl DomLinks for AuthoredRecorded {
    type At = Option<Span>;
    const AUTHORED_TOKENS_ONLY: bool = true;

    #[inline]
    fn at(span: impl FnOnce() -> Span) -> Option<Span> {
        DomRecorded::at(span)
    }

    #[inline]
    fn unauthored() -> Option<Span> {
        DomRecorded::unauthored()
    }

    #[inline]
    fn span(at: Option<Span>) -> Option<Span> {
        DomRecorded::span(at)
    }

    #[inline]
    fn mark(&self) -> (usize, usize) {
        self.0.mark()
    }

    #[inline]
    fn split_off(&mut self, mark: (usize, usize), base: u32) -> Self {
        Self(self.0.split_off(mark, base))
    }

    #[inline]
    fn remap(&mut self, map: impl Fn(u32) -> u32) {
        self.0.remap(map);
    }

    #[inline]
    fn push(&mut self, link: SpanLink) {
        self.0.push(link);
    }

    #[inline]
    fn note(&mut self, text: &str, authored: Span) {
        self.0.note(text, authored);
    }

    #[inline]
    fn noted(&self, text: &str) -> Option<Span> {
        self.0.noted(text)
    }

    #[inline]
    fn set_quiet_static(&mut self, quiet: bool) -> bool {
        self.0.set_quiet_static(quiet)
    }

    #[inline]
    fn quiet_static(&self) -> bool {
        self.0.quiet_static()
    }

    #[inline]
    fn push_composed(&mut self, _link: SpanLink) {}
}
