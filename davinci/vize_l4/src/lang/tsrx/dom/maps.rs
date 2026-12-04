//! Optional provenance for TSRX assembly. The plain mode is still a String:
//! it allocates no link storage and does not evaluate origin closures.

use alloc::vec::Vec;
use core::ops::Range;
use vize_l0::{Span, String};
use vize_l1_to_l2::Lowered;
use vize_l2::analysis::pass_facts::L2Analyses;

use super::super::component::Component;
use crate::targets::dom::artifact::{
    DomEmit, DomEmitOptions, EmitError, RecordedDomEmit, emit_dom_recorded_with_options,
    emit_dom_with_options,
};
use crate::write::{EmitDocument, SpanLink};

pub(super) trait Text: Sized {
    fn from_str(text: &str) -> Self;
    fn with_capacity(capacity: usize) -> Self;
    fn as_str(&self) -> &str;
    fn push_str(&mut self, text: &str);
    fn push(&mut self, ch: char);
    fn copy(&mut self, source: &str, span: Span);
    fn copy_slice(&mut self, source: &str, text: &str);
    fn named(&mut self, text: &str, origin: impl FnOnce() -> Option<Span>, name: &str);
    fn quoted(&mut self, value: &str, origin: impl FnOnce() -> Option<Span>);
    fn append(&mut self, other: &Self);
}

impl Text for String {
    #[inline(always)]
    fn from_str(text: &str) -> Self {
        Self::from(text)
    }
    #[inline(always)]
    fn with_capacity(capacity: usize) -> Self {
        Self::with_capacity(capacity)
    }
    #[inline(always)]
    fn as_str(&self) -> &str {
        self.as_str()
    }
    #[inline(always)]
    fn push_str(&mut self, text: &str) {
        self.push_str(text);
    }
    #[inline(always)]
    fn push(&mut self, ch: char) {
        self.push(ch);
    }
    #[inline(always)]
    fn copy(&mut self, source: &str, span: Span) {
        self.push_str(
            source
                .get(span.start as usize..span.end as usize)
                .unwrap_or_default(),
        );
    }
    #[inline(always)]
    fn copy_slice(&mut self, _source: &str, text: &str) {
        self.push_str(text);
    }
    #[inline(always)]
    fn named(&mut self, text: &str, _origin: impl FnOnce() -> Option<Span>, _name: &str) {
        self.push_str(text);
    }
    #[inline(always)]
    fn quoted(&mut self, value: &str, _origin: impl FnOnce() -> Option<Span>) {
        vize_l0::js_string::push_js_string_literal(self, value);
    }
    #[inline(always)]
    fn append(&mut self, other: &Self) {
        self.push_str(other);
    }
}

pub(super) struct Mapped {
    document: EmitDocument,
}

impl Text for Mapped {
    fn from_str(text: &str) -> Self {
        let mut mapped = Self::with_capacity(text.len());
        mapped.push_str(text);
        mapped
    }
    fn with_capacity(capacity: usize) -> Self {
        Self {
            document: EmitDocument::with_capacity(capacity, true),
        }
    }
    fn as_str(&self) -> &str {
        self.document.as_str()
    }
    fn push_str(&mut self, text: &str) {
        self.document.push_str(text);
    }
    fn push(&mut self, ch: char) {
        self.document.push_char(ch);
    }
    fn copy(&mut self, source: &str, span: Span) {
        let Some(text) = source.get(span.start as usize..span.end as usize) else {
            return;
        };
        // Identity runs keep each scalar boundary, including copied host
        // identifiers, literals, comments and every kind of line terminator.
        for (offset, ch) in text.char_indices() {
            let at = span.start + offset as u32;
            self.document.push_linked(
                text.get(offset..offset + ch.len_utf8()).unwrap_or_default(),
                Span::new(at, at + ch.len_utf8() as u32),
            );
        }
    }
    fn copy_slice(&mut self, source: &str, text: &str) {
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
    fn named(&mut self, text: &str, origin: impl FnOnce() -> Option<Span>, name: &str) {
        match origin() {
            Some(span) => self.document.push_named(text, span, name),
            None => self.document.push_str(text),
        }
    }
    fn quoted(&mut self, value: &str, origin: impl FnOnce() -> Option<Span>) {
        let mut literal = String::default();
        vize_l0::js_string::push_js_string_literal(&mut literal, value);
        match origin() {
            Some(span) => self.document.push_linked(&literal, span),
            None => self.document.push_str(&literal),
        }
    }
    fn append(&mut self, other: &Self) {
        self.document.push_spanned(&other.document);
    }
}

impl Mapped {
    pub(super) fn finish(self, source: &str) -> EmitDocument {
        let (text, mut links) = self.document.into_parts();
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

/// Serialize finite intervals, so generated imports and assembly punctuation
/// do not inherit the preceding host token's source position.
pub(super) fn source_map(document: &EmitDocument, filename: &str, source: &str) -> String {
    use crate::write::source_map::SourceMapBuilder;
    use alloc::collections::BTreeSet;
    use core::cmp::Reverse;

    let links = document.links();
    let mut events = Vec::with_capacity(links.len() * 2);
    for (index, link) in links.iter().enumerate().filter(|(_, link)| link.segment) {
        let start = link.generated.start;
        let mut end = link.generated.end;
        if start == end || link.authored.start == link.authored.end {
            // A structural unit anchor owns the scalar at its position only.
            let Some(ch) = document
                .as_str()
                .get(start as usize..)
                .and_then(|text| text.chars().next())
            else {
                continue;
            };
            end = start + ch.len_utf8() as u32;
        }
        events.push((start, true, index, end - start));
        events.push((end, false, index, end - start));
    }
    events.sort_unstable_by_key(|(offset, starts, index, _)| (*offset, *starts, *index));
    let mut active = BTreeSet::new();
    let mut builder = SourceMapBuilder::new();
    let mut unmapped = Vec::new();
    let mut cursor = 0;
    while let Some(&(offset, _, _, _)) = events.get(cursor) {
        while let Some(&(_, starts, index, len)) =
            events.get(cursor).filter(|event| event.0 == offset)
        {
            let key = (len, Reverse(index));
            if starts {
                active.insert(key);
            } else {
                active.remove(&key);
            }
            cursor += 1;
        }
        match active
            .first()
            .and_then(|(_, Reverse(index))| links.get(*index))
        {
            Some(link) => match &link.name {
                Some(name) => builder.add_named(offset as usize, link.authored.start, name),
                None => builder.add_raw(offset as usize, link.authored.start),
            },
            None => unmapped.push(offset),
        }
    }
    builder.finish_partial(document.as_str(), filename, source, &unmapped)
}

/// Key origins come from the accepted parameter AST, never a textual search.
pub(super) fn prop_key(component: &Component<'_>, index: usize, key: &str) -> Option<Span> {
    use oxc_ast::ast::{BindingPattern, PropertyKey};
    let param = component.params.items.first()?;
    let BindingPattern::ObjectPattern(pattern) = &param.pattern else {
        return None;
    };
    match &pattern.properties.get(index)?.key {
        PropertyKey::StaticIdentifier(id) if id.name == key => {
            Some(Span::new(id.span.start, id.span.end))
        }
        _ => None,
    }
}

pub(super) fn rest_origin(component: &Component<'_>) -> Option<Span> {
    use oxc_ast::ast::BindingPattern;
    let param = component.params.items.first()?;
    let BindingPattern::ObjectPattern(pattern) = &param.pattern else {
        return None;
    };
    match pattern.rest.as_ref().map(|rest| &rest.argument) {
        Some(BindingPattern::BindingIdentifier(id)) => Some(Span::new(id.span.start, id.span.end)),
        _ => None,
    }
}

pub(super) fn name_origin<'a>(
    program: &'a oxc_ast::ast::Program<'a>,
    component: &Component<'_>,
) -> Option<Span> {
    use oxc_ast_visit::Visit;
    struct Find<'a> {
        name: &'a str,
        start: u32,
        found: Option<Span>,
    }
    impl<'a> Visit<'a> for Find<'_> {
        fn visit_function(
            &mut self,
            function: &oxc_ast::ast::Function<'a>,
            _: oxc_syntax::scope::ScopeFlags,
        ) {
            if function.span.start == self.start
                && let Some(id) = &function.id
                && id.name == self.name
            {
                self.found = Some(Span::new(id.span.start, id.span.end));
            }
        }
    }
    let mut find = Find {
        name: component.name,
        start: component.span.start,
        found: None,
    };
    find.visit_program(program);
    find.found
}

pub(super) trait Mode {
    type Text: Text;
    type Emission;
    fn emit<'f, P>(
        lowered: &'f Lowered<'_, P>,
        facts: &'f L2Analyses,
        options: &DomEmitOptions<'f>,
    ) -> Result<Self::Emission, EmitError>;
    fn plain(emission: &Self::Emission) -> &DomEmit;
    fn section(out: &mut Self::Text, emission: &Self::Emission, range: Range<usize>);
}

pub(super) struct Plain;
impl Mode for Plain {
    type Text = String;
    type Emission = DomEmit;
    #[inline(always)]
    fn emit<'f, P>(
        lowered: &'f Lowered<'_, P>,
        facts: &'f L2Analyses,
        options: &DomEmitOptions<'f>,
    ) -> Result<DomEmit, EmitError> {
        emit_dom_with_options(lowered, facts, options)
    }
    #[inline(always)]
    fn plain(emission: &DomEmit) -> &DomEmit {
        emission
    }
    #[inline(always)]
    fn section(out: &mut String, emission: &DomEmit, range: Range<usize>) {
        out.push_str(emission.code.get(range).unwrap_or_default());
    }
}

pub(super) struct Record;
impl Mode for Record {
    type Text = Mapped;
    type Emission = RecordedDomEmit;
    fn emit<'f, P>(
        lowered: &'f Lowered<'_, P>,
        facts: &'f L2Analyses,
        options: &DomEmitOptions<'f>,
    ) -> Result<RecordedDomEmit, EmitError> {
        emit_dom_recorded_with_options(lowered, facts, options)
    }
    fn plain(emission: &RecordedDomEmit) -> &DomEmit {
        &emission.emit
    }
    fn section(out: &mut Mapped, emission: &RecordedDomEmit, range: Range<usize>) {
        let Some(text) = emission.emit.code.get(range.clone()) else {
            return;
        };
        let mut links: Vec<SpanLink> = Vec::new();
        for link in &emission.links {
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
        out.document
            .push_spanned(&EmitDocument::from_parts(String::from(text), links));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link(generated: (u32, u32), authored: (u32, u32)) -> SpanLink {
        SpanLink {
            generated: Span::new(generated.0, generated.1),
            authored: Span::new(authored.0, authored.1),
            name: None,
            segment: true,
        }
    }
    fn mappings(document: EmitDocument, source: &str) -> String {
        let json = source_map(&document, "file.tsrx", source);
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
        let emission = RecordedDomEmit {
            emit: DomEmit {
                preamble: String::default(),
                code: String::from("headTOKENtail"),
                helpers: Default::default(),
                sections: crate::targets::dom::artifact::DomEmitSections {
                    imports_len: 0,
                    assets_start: 0,
                    assets_end: 0,
                    return_expr_start: 0,
                    return_expr_end: 0,
                },
            },
            links: alloc::vec![
                link((0, 13), (0, 13)),
                link((4, 9), (4, 9)),
                link((9, 9), (10, 10))
            ],
            composed: Vec::new(),
            budget: None,
        };
        let mut out = Mapped::from_str("prefix ");
        Record::section(&mut out, &emission, 4..9);
        out.push_str("\nwrapper");
        let document = out.finish("headTOKENtail");
        assert_eq!(document.as_str(), "prefix TOKEN\nwrapper");
        assert_eq!(document.links(), &[link((7, 12), (4, 9))]);
        assert_eq!(mappings(document, "headTOKENtail").as_str(), "OAAI,K");
    }
}
