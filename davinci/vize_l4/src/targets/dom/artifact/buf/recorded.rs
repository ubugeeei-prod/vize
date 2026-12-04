//! The DOM emitter's recording sink.

use alloc::vec::Vec as StdVec;

use vize_l0::Span;
use vize_l2::op::Region;

use crate::targets::dom::artifact::{
    EmitCx, EmitError, cache_slots, component, directive, filter, fragment::emit_root,
    run::EmitBody,
};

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
    authored_tokens_only: bool,
}

impl DomRecorded {
    pub(in crate::targets::dom::artifact) fn authored_tokens() -> Self {
        Self {
            authored_tokens_only: true,
            ..Self::default()
        }
    }
    /// The ordinary links, and the composed-only links with their places,
    /// over the finished render `code` of the template `source`.
    #[inline]
    pub(in crate::targets::dom::artifact) fn into_parts(
        mut self,
        source: &str,
        code: &str,
    ) -> (Recorded, StdVec<(usize, SpanLink)>) {
        if !self.authored_tokens_only {
            compose_loop_aliases(
                source,
                code,
                self.links.links(),
                &mut self.loops,
                &mut self.composed,
            );
        }
        (self.links, self.composed)
    }

    /// Note the template's loops before the render function is written.
    #[inline]
    pub(in crate::targets::dom::artifact) fn collect_loops(
        &mut self,
        source: &str,
        root: &vize_l2::op::Region<'_>,
    ) {
        if !self.authored_tokens_only {
            collect_loops(source, root, &mut self.loops);
        }
    }
}

// Keep requested recording entries separate from ordinary emitter instantiations.
impl EmitBody for DomRecorded {
    type Root<'r> = &'r Region<'r>;

    #[inline]
    fn root<'r>(root: &'r Region<'r>) -> &'r Region<'r> {
        root
    }

    #[cold]
    #[inline(never)]
    fn emit_root(cx: &mut EmitCx<'_, Self>, root: &Region<'_>) -> Result<(), EmitError> {
        let source = cx.source;
        cx.buf.links_mut().collect_loops(source, root);
        emit_root(cx, root)
    }

    #[cold]
    #[inline(never)]
    fn component_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str], root: &Region<'_>) -> bool {
        component::emit_resolves_linked(cx, names, root)
    }

    #[cold]
    #[inline(never)]
    fn directive_resolves(cx: &mut EmitCx<'_, Self>, names: &[&str]) -> bool {
        directive::emit_resolves(cx, names)
    }

    #[cold]
    #[inline(never)]
    fn filter_resolves(cx: &mut EmitCx<'_, Self>, names: &[vize_l0::String]) {
        filter::emit_resolves(cx, names);
    }

    #[cold]
    #[inline(never)]
    fn renumber(cx: &mut EmitCx<'_, Self>) {
        cache_slots::renumber(cx);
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
        let mut split = Self {
            authored_tokens_only: self.authored_tokens_only,
            ..Self::default()
        };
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
        if !self.authored_tokens_only {
            self.composed.push((self.links.links().len(), link));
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

    #[inline]
    fn authored_tokens_only(&self) -> bool {
        self.authored_tokens_only
    }
}

/// `link` with its generated offsets moved through `map`.
#[inline]
fn shifted(mut link: SpanLink, map: impl Fn(u32) -> u32) -> SpanLink {
    link.generated = Span::new(map(link.generated.start), map(link.generated.end));
    link
}
