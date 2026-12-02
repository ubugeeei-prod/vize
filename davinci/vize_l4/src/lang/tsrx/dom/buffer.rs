//! Module assembly over neutral emission links, with a zero-sized plain sink.
use crate::targets::dom::artifact::{
    DomEmit, DomEmitOptions, EmitError, PreparedDom, emit_dom_recorded_with_options,
    emit_dom_with_options,
};
use crate::write::{EmitDocument, LinkSink, NoLinks, Recorded};
use core::ops::{Deref, DerefMut};
use vize_l0::{Span, String};
use vize_l1::markup::tsrx::TsrxModule;

pub(super) trait ModuleLinks: LinkSink {
    type Origin<'a>: Copy;
    fn origin<'a>(module: &'a TsrxModule<'a>) -> Self::Origin<'a>;
    fn original_span(origin: Self::Origin<'_>, text: &str) -> Option<Span>;
    fn emit<'f, P>(
        prepared: &'f PreparedDom<'_, '_, P>,
        options: &DomEmitOptions<'f>,
    ) -> Result<(DomEmit, Self), EmitError>;
    fn append_range(&mut self, other: &Self, selected: Span, base: u32) -> bool;
    fn append_all(&mut self, other: &Self, base: u32);
}

impl ModuleLinks for NoLinks {
    type Origin<'a> = ();
    #[inline(always)]
    fn origin<'a>(_: &'a TsrxModule<'a>) {}
    #[inline(always)]
    fn original_span(_: (), _: &str) -> Option<Span> {
        None
    }
    #[inline(always)]
    fn emit<'f, P>(
        prepared: &'f PreparedDom<'_, '_, P>,
        options: &DomEmitOptions<'f>,
    ) -> Result<(DomEmit, Self), EmitError> {
        emit_dom_with_options(prepared, options).map(|emit| (emit, Self))
    }
    #[inline(always)]
    fn append_range(&mut self, _: &Self, _: Span, _: u32) -> bool {
        true
    }
    #[inline(always)]
    fn append_all(&mut self, _: &Self, _: u32) {}
}

impl ModuleLinks for Recorded {
    type Origin<'a> = &'a TsrxModule<'a>;
    fn origin<'a>(module: &'a TsrxModule<'a>) -> Self::Origin<'a> {
        module
    }
    fn original_span(origin: Self::Origin<'_>, text: &str) -> Option<Span> {
        origin.borrowed_source_span(text)
    }
    fn emit<'f, P>(
        prepared: &'f PreparedDom<'_, '_, P>,
        options: &DomEmitOptions<'f>,
    ) -> Result<(DomEmit, Self), EmitError> {
        let mut recorded = emit_dom_recorded_with_options(prepared, options)?;
        recorded.merge_composed();
        let mut links = Self::default();
        links.links_mut().extend(recorded.links);
        Ok((recorded.emit, links))
    }
    fn append_range(&mut self, other: &Self, selected: Span, base: u32) -> bool {
        if selected.start == selected.end {
            return true;
        }
        if other.links().iter().any(|link| {
            link.generated.start < selected.end
                && link.generated.end > selected.start
                && (link.generated.start < selected.start || link.generated.end > selected.end)
        }) {
            return false;
        }
        self.links_mut().extend(
            other
                .links()
                .iter()
                .filter(|link| {
                    link.generated.start >= selected.start
                        && link.generated.start < selected.end
                        && link.generated.end <= selected.end
                })
                .cloned()
                .map(|mut link| {
                    link.generated = Span::new(
                        base + link.generated.start - selected.start,
                        base + link.generated.end - selected.start,
                    );
                    link
                }),
        );
        true
    }
    fn append_all(&mut self, other: &Self, base: u32) {
        self.append(other.clone(), base);
    }
}

pub(super) struct Code<L> {
    text: String,
    links: L,
}
impl<L: ModuleLinks> Code<L> {
    pub(super) fn new(text: String) -> Self {
        Self {
            text,
            links: L::default(),
        }
    }
    pub(super) fn into_string(self) -> String {
        self.text
    }
    pub(super) fn into_document(self) -> EmitDocument {
        self.links.into_document(self.text)
    }
    /// These bytes are copied directly from the retained module's exact span.
    #[inline(always)]
    pub(super) fn copy(&mut self, source: &str, span: Span) {
        let text = source
            .get(span.start as usize..span.end as usize)
            .unwrap_or_default();
        if L::RECORDING && !text.is_empty() {
            let base = self.text.len() as u32;
            self.links
                .record(Span::new(base, base + text.len() as u32), span, None);
        }
        self.text.push_str(text);
    }
    #[inline(always)]
    pub(super) fn named(&mut self, text: &str, span: Span, name: &str) {
        if L::RECORDING {
            let base = self.text.len() as u32;
            self.links
                .record(Span::new(base, base + text.len() as u32), span, Some(name));
        }
        self.text.push_str(text);
    }
    #[inline(always)]
    pub(super) fn original<'a>(&mut self, text: &str, origin: L::Origin<'a>) {
        if L::RECORDING {
            if let Some(span) = L::original_span(origin, text) {
                let base = self.text.len() as u32;
                self.links
                    .record(Span::new(base, base + text.len() as u32), span, None);
            }
        }
        self.text.push_str(text);
    }
    #[inline(always)]
    pub(super) fn part(&mut self, text: &str, links: &L, start: usize, end: usize) -> bool {
        let selected = text.get(start..end);
        if L::RECORDING && selected.is_none() {
            return false;
        }
        if L::RECORDING
            && !self.links.append_range(
                links,
                Span::new(start as u32, end as u32),
                self.text.len() as u32,
            )
        {
            return false;
        }
        self.text.push_str(selected.unwrap_or_default());
        true
    }
    #[inline(always)]
    pub(super) fn document(&mut self, other: &Self) {
        if L::RECORDING {
            self.links.append_all(&other.links, self.text.len() as u32);
        }
        self.text.push_str(&other.text);
    }
}
impl<L> Deref for Code<L> {
    type Target = String;
    fn deref(&self) -> &String {
        &self.text
    }
}
impl<L> DerefMut for Code<L> {
    fn deref_mut(&mut self) -> &mut String {
        &mut self.text
    }
}

#[cfg(test)]
mod tests {
    use super::{Code, LinkSink, NoLinks, Recorded};
    use vize_l0::{Span, String};

    #[test]
    fn plain_assembly_retains_string_layout_and_records_no_links() {
        assert_eq!(
            core::mem::size_of::<Code<NoLinks>>(),
            core::mem::size_of::<String>()
        );
        assert_eq!(
            core::mem::size_of::<Result<Code<NoLinks>, super::super::Failure>>(),
            core::mem::size_of::<Result<String, super::super::Failure>>()
        );
        let mut plain = Code::<NoLinks>::new(String::from("prefix"));
        assert!(plain.part("é😀", &NoLinks, 1, 6));
        assert_eq!(plain.as_str(), "prefix");
        plain.copy("é😀", Span::new(0, 6));
        let plain = plain.into_document();
        assert_eq!(plain.as_str(), "prefixé😀");
        assert!(plain.links().is_empty());
        assert!(!plain.is_recording());
    }

    #[test]
    fn copied_assembly_retains_one_original_range_until_map_serialization() {
        let mut recorded = Code::<Recorded>::new(String::from("prefix"));
        recorded.copy("é😀", Span::new(0, 6));
        let recorded = recorded.into_document();
        assert_eq!(recorded.as_str(), "prefixé😀");
        assert_eq!(recorded.links().len(), 1);
        assert_eq!(recorded.links()[0].generated, Span::new(6, 12));
        assert_eq!(recorded.links()[0].authored, Span::new(0, 6));
    }

    #[test]
    fn invalid_recorded_section_or_crossing_link_refuses_before_mutating_output() {
        let mut links = Recorded::default();
        links.record(Span::new(0, 6), Span::new(0, 6), None);
        let mut out = Code::<Recorded>::new(String::from("prefix"));
        assert!(!out.part("é😀", &links, 1, 6));
        assert_eq!(out.as_str(), "prefix");
        assert!(out.links.links().is_empty());
        assert!(!out.part("é😀", &links, 2, 6));
        assert_eq!(out.as_str(), "prefix");
        assert!(out.links.links().is_empty());
        assert!(out.part("é😀", &links, 0, 6));
        assert_eq!(out.as_str(), "prefixé😀");
        assert_eq!(out.links.links()[0].generated, Span::new(6, 12));
    }
}
