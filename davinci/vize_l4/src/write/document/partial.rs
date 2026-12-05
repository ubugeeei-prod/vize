//! Requested linked text with finite authored provenance.
//!
//! Text and links collect separately, then move into the shared document.

use super::{EmitDocument, SpanLink};
use alloc::vec::Vec;
use core::ops::Range;
#[cfg(target_pointer_width = "64")]
use vize_l0::string_builder::TextBuf;
use vize_l0::{Span, String};
#[cfg(not(target_pointer_width = "64"))]
type TextBuf = String;

pub(crate) struct Mapped {
    text: TextBuf,
    links: Vec<SpanLink>,
}

impl Mapped {
    #[cfg(test)]
    pub(crate) fn from_str(text: &str) -> Self {
        let mut mapped = Self::with_capacity(text.len());
        mapped.push_str(text);
        mapped
    }
    pub(crate) fn with_capacity(capacity: usize) -> Self {
        #[cfg(target_pointer_width = "64")]
        let text = if capacity <= core::mem::size_of::<String>() {
            TextBuf::new()
        } else {
            TextBuf::with_capacity(capacity.max(Self::minimum_heap_capacity()))
        };
        #[cfg(not(target_pointer_width = "64"))]
        let text = String::with_capacity(capacity);
        Self {
            text,
            links: Vec::new(),
        }
    }
    pub(crate) fn as_str(&self) -> &str {
        self.text.as_str()
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn push_str(&mut self, text: &str) {
        self.push_text(text);
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn push(&mut self, ch: char) {
        self.reserve_text(ch.len_utf8());
        self.text.push(ch);
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn copy(&mut self, source: &str, span: Span) {
        let Some(text) = source.get(span.start as usize..span.end as usize) else {
            return;
        };
        // Identity runs keep each scalar boundary, including copied host
        // identifiers, literals, comments and every kind of line terminator.
        for (offset, ch) in text.char_indices() {
            let at = span.start + offset as u32;
            self.linked(
                text.get(offset..offset + ch.len_utf8()).unwrap_or_default(),
                Span::new(at, at + ch.len_utf8() as u32),
                None,
            );
        }
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn copy_slice(&mut self, source: &str, text: &str) {
        let start = (text.as_ptr() as usize).checked_sub(source.as_ptr() as usize);
        let span = start.and_then(|start| {
            let end = start.checked_add(text.len())?;
            (end <= source.len()).then(|| Span::new(start as u32, end as u32))
        });
        match span {
            Some(span) => self.copy(source, span),
            None => {
                self.push_str(text);
            }
        }
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn named(&mut self, text: &str, origin: Option<Span>, name: &str) {
        match origin {
            Some(span) => self.linked(text, span, Some(name)),
            None => self.push_text(text),
        }
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn quoted(&mut self, value: &str, origin: Option<Span>) {
        let mut literal = String::default();
        vize_l0::js_string::push_js_string_literal(&mut literal, value);
        match origin {
            Some(span) => self.linked(&literal, span, None),
            None => self.push_text(&literal),
        }
    }
    #[cold]
    #[inline(never)]
    pub(crate) fn append(&mut self, other: &Self) {
        let base = self.text.len() as u32;
        self.links
            .extend(other.links.iter().map(|link| link.rebased(base)));
        self.push_text(other.as_str());
    }

    fn linked(&mut self, text: &str, authored: Span, name: Option<&str>) {
        let start = self.text.len() as u32;
        self.links.push(SpanLink {
            generated: Span::new(start, start + text.len() as u32),
            authored,
            name: name.map(String::new),
            segment: true,
        });
        self.push_text(text);
    }

    fn push_text(&mut self, text: &str) {
        self.reserve_text(text.len());
        self.text.push_str(text);
    }

    #[cfg(target_pointer_width = "64")]
    fn minimum_heap_capacity() -> usize {
        // The pinned CompactString has three inline words and requires one
        // additional word for its minimum heap allocation on each platform.
        core::mem::size_of::<String>() + core::mem::size_of::<usize>()
    }

    #[cfg(target_pointer_width = "64")]
    fn reserve_text(&mut self, additional: usize) {
        let len = self.text.len();
        let Some(required) = len.checked_add(additional) else {
            self.text.reserve_exact(additional);
            return;
        };
        if required > self.text.capacity() {
            // Retain the prior requested-only 1.5x policy; ordinary TextBuf
            // clients continue to use their own unchanged growth policy.
            let capacity = required
                .max(len.saturating_mul(3) / 2)
                .max(Self::minimum_heap_capacity());
            self.text.reserve_exact(capacity - len);
        }
    }

    // CompactString's own push already reserves with its original policy.
    #[cfg(not(target_pointer_width = "64"))]
    #[inline(always)]
    fn reserve_text(&mut self, _additional: usize) {}
}

impl Mapped {
    #[cold]
    #[inline(never)]
    pub(crate) fn finish(self, source: &str) -> EmitDocument {
        #[cfg(target_pointer_width = "64")]
        let text = self.text.into_compact();
        #[cfg(not(target_pointer_width = "64"))]
        let text = self.text;
        let mut links = self.links;
        if u32::try_from(text.len()).is_err() || u32::try_from(source.len()).is_err() {
            links.clear();
        }
        links.retain(|link| {
            text.as_str()
                .get(link.generated.start as usize..link.generated.end as usize)
                .is_some()
                && source
                    .get(link.authored.start as usize..link.authored.end as usize)
                    .is_some()
        });
        EmitDocument::from_parts(text, links)
    }
}

impl Mapped {
    #[cold]
    #[inline(never)]
    pub(crate) fn section(&mut self, code: &str, recorded: &[SpanLink], range: Range<usize>) {
        let Some(text) = code.get(range.clone()) else {
            return;
        };
        let mut links: Vec<SpanLink> = Vec::new();
        for link in recorded {
            if link.authored == Span::new(0, 0) {
                continue;
            }
            let start = link.generated.start as usize;
            let end = link.generated.end as usize;
            if start == end && !range.contains(&start) {
                continue;
            }
            if end < range.start
                || start > range.end
                || (start < end && (end == range.start || start == range.end))
            {
                continue;
            }
            // A section never claims the unknown authored extent of a link
            // crossing its cut. Leave that interval unmapped.
            if start < range.start || end > range.end {
                continue;
            }
            let mut link = link.clone();
            link.generated = Span::new((start - range.start) as u32, (end - range.start) as u32);
            links.push(link);
        }
        let base = self.text.len() as u32;
        self.links
            .extend(links.iter().map(|link| link.rebased(base)));
        self.push_text(text);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_pointer_width = "32")]
    fn large_32_bit_finish_preserves_original_heap() {
        let limit = (1usize << 24) - 2;
        let source = "export const 雪 = '🌸';\n";
        for capacity in [limit - 1, limit, limit + 1, limit + 1024] {
            let mut expected = String::with_capacity(capacity);
            expected.push_str(source);
            let mut mapped = Mapped::with_capacity(capacity);
            mapped.copy(source, Span::new(0, source.len() as u32));
            let capacity_before = mapped.text.capacity();
            let pointer = mapped.as_str().as_ptr();
            let document = mapped.finish(source);
            assert_eq!(document.as_str(), expected.as_str());
            assert_eq!(document.text.capacity(), expected.capacity());
            assert_eq!(document.as_str().as_ptr(), pointer);
            assert_eq!(document.links().len(), source.chars().count());
            for link in document.links() {
                assert_eq!(link.generated, link.authored);
            }
            eprintln!(
                "MAPPED32_RECEIPT {}",
                serde_json::json!({
                    "requestedCapacity": capacity,
                    "capacityBefore": capacity_before,
                    "capacityAfter": document.text.capacity(),
                    "pointerBefore": pointer as usize,
                    "pointerAfter": document.as_str().as_ptr() as usize,
                    "text": document.as_str(),
                    "links": document.links().iter().map(|link| serde_json::json!({
                        "generated": [link.generated.start, link.generated.end],
                        "authored": [link.authored.start, link.authored.end],
                        "name": link.name.as_ref().map(|name| name.as_str()),
                        "segment": link.segment,
                    })).collect::<Vec<_>>(),
                })
            );
        }
    }

    fn link(generated: (u32, u32), authored: (u32, u32)) -> SpanLink {
        SpanLink {
            generated: Span::new(generated.0, generated.1),
            authored: Span::new(authored.0, authored.1),
            name: None,
            segment: true,
        }
    }
    fn mappings(document: EmitDocument, source: &str) -> String {
        let json = document.partial_source_map("file.tsrx", source);
        let value: serde_json::Value = serde_json::from_str(&json).unwrap();
        String::from(value["mappings"].as_str().unwrap())
    }

    #[test]
    fn finite_runs_emit_one_field_gaps_and_adjacent_runs_remain_mapped() {
        let document = EmitDocument::from_parts(
            String::from("a?bc!"),
            alloc::vec![
                link((0, 1), (0, 1)),
                link((2, 3), (1, 2)),
                link((3, 4), (2, 3))
            ],
        );
        // [g0,s0,l0,c0], [g+1], [g+1,s0,l0,c+1],
        // [g+1,s0,l0,c+1], [g+1]. The byte at each gap has no source.
        assert_eq!(mappings(document, "abc").as_str(), "AAAA,C,CAAC,CAAC,C");
    }

    #[test]
    fn unit_anchor_owns_one_scalar_and_an_eof_anchor_owns_nothing() {
        let document = EmitDocument::from_parts(
            String::from("(helper)"),
            alloc::vec![link((0, 8), (1, 1)), link((8, 8), (2, 2))],
        );
        assert_eq!(mappings(document, "xyz").as_str(), "AAAC,C");
    }

    #[test]
    fn section_rebases_proven_links_and_omits_a_link_crossing_the_cut() {
        let code = "headTOKENtail";
        let links = alloc::vec![
            link((0, 13), (0, 13)),
            link((4, 9), (4, 9)),
            link((9, 9), (10, 10))
        ];
        let mut out = Mapped::from_str("prefix ");
        out.section(code, &links, 4..9);
        out.push_str("\nwrapper");
        let document = out.finish("headTOKENtail");
        assert_eq!(document.as_str(), "prefix TOKEN\nwrapper");
        assert_eq!(document.links(), &[link((7, 12), (4, 9))]);
        assert_eq!(mappings(document, "headTOKENtail").as_str(), "OAAI,K");
    }
}
